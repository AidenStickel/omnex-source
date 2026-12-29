# Phone voice 9.5: makes test/fixtures/wake_samples.json. Synthetic "Hey Omnex" and near-miss clips with Kokoro
# (27 English voices, five speeds, room noise), each transcribed exactly like the phone does it
# (voice_engine.dart _transcribe: the same 20M streaming zipformer), the old way and with the warm-up primer.
# Needs: pip install sherpa-onnx numpy; the Kokoro multi-lang v1.0 model; the phone wake model; a folder
# with extra-us.txt / extra-gb.txt ("omnex ˈɑmnɛks" lexicon lines). Writes primer.pcm (assets/voice) there.
# Usage: python -I wake_samples.py <kokoro_dir> <zipformer_dir> <out.json> <extra_dir>
import json
import sys
import time

import numpy as np
import sherpa_onnx

kdir, zdir, out = sys.argv[1], sys.argv[2], sys.argv[3]
rng = np.random.default_rng(20261224)


EXTRA = sys.argv[4]


def tts_for(lexicon):
    return sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
        kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(model=f"{kdir}/model.onnx", voices=f"{kdir}/voices.bin", tokens=f"{kdir}/tokens.txt",
                                                       data_dir=f"{kdir}/espeak-ng-data", dict_dir=f"{kdir}/dict", lexicon=f"{EXTRA}/extra-{lexicon[8:10]}.txt,{kdir}/{lexicon}", lang="en-us" if "us" in lexicon else "en-gb"),
        num_threads=2)))


us, gb = tts_for("lexicon-us-en.txt"), tts_for("lexicon-gb-en.txt")
asr = sherpa_onnx.OnlineRecognizer.from_transducer(tokens=f"{zdir}/tokens.txt", encoder=f"{zdir}/encoder.int8.onnx", decoder=f"{zdir}/decoder.int8.onnx",
                                                   joiner=f"{zdir}/joiner.int8.onnx", num_threads=2, sample_rate=16000, feature_dim=80, decoding_method="greedy_search")
NAMES = ["af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
         "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
         "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis"]
SPEAKERS = [i for i in range(28) if NAMES[i] != "am_santa"]

WAKE = [("Hey Omnex", s, n) for s in (0.85, 0.95, 1.0, 1.1, 1.2) for n in ("clean", 20, 10)] + [("Hey, Omnex.", s, n) for s in (0.9, 1.05) for n in ("clean", 15)]
BREATH = [(t, s, n) for t in ("Hey Omnex, open notes", "Hey Omnex, what time is it", "Hey Omnex, set a timer for five minutes", "Hey Omnex, call mom") for (s, n) in ((1.0, "clean"), (1.1, 15))]
NEG = ["Hey Siri", "OK Google", "Alexa, play some music", "Hey honey", "Hey, on next Monday", "I bought an omelette", "Hey Tom, next please", "Home next",
       "Hey Max", "Hey Alex", "Open the next one", "Hey, I'm next", "Hey Omar", "Hey Mona", "Almost next", "Hey, come next", "The next bus leaves at ten",
       "Honey, is it next week", "Hey, ominous clouds", "Hey Monica", "Okay, next", "Hey Nick", "Hey, I'm an ex", "Omnibus", "On next Tuesday we fly home",
       "Hey, what's next", "Hey man, nice", "I'll have an omelette and some snacks", "Hey, open the window", "Many necks were sore"]


def resample(x, sr):
    if sr == 16000:
        return x.astype(np.float32)
    n = int(len(x) * 16000 / sr)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def noise(n):
    w = rng.standard_normal(n)
    pink = np.convolve(w, np.ones(8) / 8, mode="same")  # a little low-passed, like room noise
    return pink / (np.sqrt(np.mean(pink ** 2)) + 1e-9)


def mix(x, snr):
    level = np.sqrt(np.mean(x ** 2)) + 1e-9
    lead = int(2.0 * 16000)  # the phone reads 2 s before the burst
    y = np.concatenate([np.zeros(lead, np.float32), x])
    if snr == "clean":
        return (y + noise(len(y)) * level * 10 ** (-60 / 20)).astype(np.float32)
    return (y + noise(len(y)) * level * 10 ** (-snr / 20)).astype(np.float32)


def decode(samples, primer):
    s = asr.create_stream()
    s.accept_waveform(16000, np.zeros(8000, np.float32))
    p = ""
    if primer is not None:
        s.accept_waveform(16000, primer)
        s.accept_waveform(16000, np.zeros(12800, np.float32))
        while asr.is_ready(s):
            asr.decode_stream(s)
        p = asr.get_result(s)
    s.accept_waveform(16000, samples)
    s.accept_waveform(16000, np.zeros(8000, np.float32))
    s.input_finished()
    while asr.is_ready(s):
        asr.decode_stream(s)
    full = asr.get_result(s)
    return (full[len(p):] if full.startswith(p) else full).strip()


PRIMER = None


def hear(samples):
    return {"text": decode(samples, None), "primed": decode(samples, PRIMER)}


cache = {}


def synth(text, sid, speed):
    k = (text, sid, speed)
    if k not in cache:
        eng = gb if NAMES[sid].startswith("b") else us
        a = eng.generate(text, sid=sid, speed=speed)
        cache[k] = resample(np.array(a.samples, np.float32), a.sample_rate)
    return cache[k]


a = gb.generate("okay", sid=21, speed=1.0)
PRIMER = resample(np.array(a.samples, np.float32), a.sample_rate)
np.clip(PRIMER * 32767, -32768, 32767).astype("<i2").tofile(f"{EXTRA}/primer.pcm")
rows = []
t0 = time.time()
for sid in SPEAKERS:
    for kind, items in (("wake", WAKE), ("breath", BREATH)):
        for i, (text, speed, snr) in enumerate(items):
            x = synth(text, sid, speed)
            rows.append({"speaker": NAMES[sid], "kind": kind, "phrase": text, "speed": speed, "noise": snr, "ms": int(len(x) / 16), **hear(mix(x, snr))})
    for text in NEG:
        speed = float(rng.choice([0.9, 1.0, 1.1]))
        snr = ["clean", 20, 10][int(rng.integers(0, 3))]
        x = synth(text, sid, speed)
        rows.append({"speaker": NAMES[sid], "kind": "negative", "phrase": text, "speed": speed, "noise": snr, "ms": int(len(x) / 16), **hear(mix(x, snr))})
    cache.clear()
    print(f"{NAMES[sid]} done, {len(rows)} clips, {time.time() - t0:.0f} s", flush=True)

with open(out, "w", encoding="utf-8") as f:
    json.dump(rows, f, indent=0)
print("wrote", len(rows))
