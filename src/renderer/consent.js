window.saruBridge.onData((data) => {
  const origin = document.getElementById('origin');
  if (origin) origin.textContent = data && data.origin ? data.origin : 'Bilinmeyen site';
});
document.getElementById('allow').addEventListener('click', () => window.saruBridge.consent(true));
document.getElementById('deny').addEventListener('click', () => window.saruBridge.consent(false));
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.saruBridge.consent(false);
  if (event.key === 'Enter') window.saruBridge.consent(true);
});
