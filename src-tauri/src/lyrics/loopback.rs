//! The PC's sound, for live captions: WASAPI loopback capture of the default speakers (what you hear), on its own
//! thread, handed on as mono samples at the speakers' rate. Nothing is recorded or saved; the samples only feed the
//! caption chunks. Windows only; other systems say so.

use std::sync::atomic::AtomicBool;

/// Captures until `stop` is set. `sink` gets mono samples and their rate; `gap` is called when sound stopped for over
/// a second (Windows sends nothing while nothing plays).
#[cfg(windows)]
pub fn run(stop: &AtomicBool, mut sink: impl FnMut(&[f32], u32), mut gap: impl FnMut()) -> Result<(), String> {
    use super::audio::{downmix, i16_to_f32};
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use windows::Win32::Media::Audio::{eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

    let err = |what: &str, e: windows::core::Error| format!("Couldn't {what} the PC's sound ({}).", e.message());
    // SAFETY: plain WASAPI calls on this thread; the mix format pointer is read unaligned and freed once.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let out = (|| -> Result<(), String> {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| err("open", e))?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|e| err("find the speakers for", e))?;
            let client: IAudioClient = dev.Activate(CLSCTX_ALL, None).map_err(|e| err("open", e))?;
            let fmt = client.GetMixFormat().map_err(|e| err("read", e))?;
            let f: WAVEFORMATEX = std::ptr::read_unaligned(fmt);
            let (tag, channels, rate, bits) = (f.wFormatTag, f.nChannels as usize, f.nSamplesPerSec, f.wBitsPerSample);
            // WAVE_FORMAT_EXTENSIBLE: the real format is the first 4 bytes of its SubFormat GUID (offset 24).
            let sub = if tag == 0xFFFE && f.cbSize >= 22 { std::ptr::read_unaligned((fmt as *const u8).add(24) as *const u32) } else { tag as u32 };
            let float = sub == 3 && bits == 32;
            let pcm16 = sub == 1 && bits == 16;
            let init = if float || pcm16 {
                client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, fmt, None).map_err(|e| err("listen to", e))
            } else {
                Err(format!("The speakers use a sound format captions can't read ({bits}-bit, type {sub})."))
            };
            CoTaskMemFree(Some(fmt as *const _));
            init?;
            let cap: IAudioCaptureClient = client.GetService().map_err(|e| err("listen to", e))?;
            client.Start().map_err(|e| err("listen to", e))?;
            let mut last = Instant::now();
            let mut quiet = false;
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(20));
                loop {
                    let n = cap.GetNextPacketSize().map_err(|e| err("listen to", e))?;
                    if n == 0 {
                        break;
                    }
                    let mut data: *mut u8 = std::ptr::null_mut();
                    let (mut frames, mut flags) = (0u32, 0u32);
                    cap.GetBuffer(&mut data, &mut frames, &mut flags, None, None).map_err(|e| err("listen to", e))?;
                    let count = frames as usize * channels;
                    let samples: Vec<f32> = if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                        vec![0.0; count]
                    } else if float {
                        std::slice::from_raw_parts(data as *const f32, count).to_vec()
                    } else {
                        i16_to_f32(std::slice::from_raw_parts(data as *const i16, count))
                    };
                    let _ = cap.ReleaseBuffer(frames);
                    sink(&downmix(&samples, channels), rate);
                    last = Instant::now();
                    quiet = false;
                }
                if !quiet && last.elapsed() > Duration::from_secs(1) {
                    quiet = true;
                    gap();
                }
            }
            let _ = client.Stop();
            Ok(())
        })();
        CoUninitialize();
        out
    }
}

#[cfg(not(windows))]
pub fn run(_stop: &AtomicBool, _sink: impl FnMut(&[f32], u32), _gap: impl FnMut()) -> Result<(), String> {
    Err("Live captions of the PC's sound work on Windows only.".into())
}

