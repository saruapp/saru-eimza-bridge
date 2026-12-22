const pinInput = document.getElementById('pin');
const errorBox = document.getElementById('error');
window.saruBridge.onData((data) => {
  const origin = document.getElementById('origin');
  const subject = document.getElementById('subject');
  if (origin) origin.textContent = data && data.origin ? data.origin : 'Bilinmeyen uygulama';
  if (subject) subject.textContent = data && data.subject ? data.subject : 'Bilinmeyen sertifika';
  pinInput.focus();
});
function submit() {
  const value = pinInput.value.trim();
  if (!value) {
    errorBox.textContent = 'PIN girin.';
    pinInput.focus();
    return;
  }
  window.saruBridge.pinSubmit(value);
}
document.getElementById('submit').addEventListener('click', submit);
document.getElementById('cancel').addEventListener('click', () => window.saruBridge.pinCancel());
pinInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    submit();
  }
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.saruBridge.pinCancel();
});
