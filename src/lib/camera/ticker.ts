// Camera: a tiny worker that ticks at the asked rate. Timers in a hidden or minimized window slow down to once a
// minute after a while; a worker's messages keep coming, so presence and gestures keep working from the tray.
const ctx = self as unknown as { onmessage: ((e: MessageEvent<number>) => void) | null; postMessage: (m: number) => void };
let timer: ReturnType<typeof setInterval> | null = null;
ctx.onmessage = (e) => {
  if (timer) clearInterval(timer);
  timer = null;
  const ms = Number(e.data);
  if (ms > 0) timer = setInterval(() => ctx.postMessage(0), ms);
};
