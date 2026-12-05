// Opened once from the side panel: asks for the microphone in a normal tab (the panel can't show the prompt).
document.getElementById('go').addEventListener('click', async () => {
  const msg = document.getElementById('msg');
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    msg.textContent = 'Done. You can talk to Omnex from the side panel now. This tab closes itself.';
    document.getElementById('go').remove();
    setTimeout(() => window.close(), 1800);
  } catch (e) {
    msg.textContent = `The microphone is still blocked (${e.name}). Allow it with the icon in the address bar, then try again.`;
  }
});
