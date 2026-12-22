let settings = null;

function renderOrigins(origins) {
  const list = document.getElementById('origins');
  const empty = document.getElementById('originsEmpty');
  list.innerHTML = '';
  const items = Array.isArray(origins) ? origins : [];
  empty.hidden = items.length > 0;
  for (const origin of items) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = origin;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger-link';
    remove.textContent = 'kaldır';
    remove.addEventListener('click', () => {
      const next = (settings.allowedOrigins || []).filter((item) => item !== origin);
      settings = { ...settings, allowedOrigins: next };
      renderOrigins(next);
    });
    li.append(span, remove);
    list.append(li);
  }
}

function render(value) {
  settings = value;
  const providerLabel =
    value.providerName === 'pkcs11'
      ? 'Akıllı kart (PKCS#11)'
      : value.providerName === 'file'
        ? 'Dosya anahtarı (geliştirme)'
        : 'Yapılandırılmadı';
  document.getElementById('status').textContent =
    `Köprü: ${value.bridgeUrl} · Sağlayıcı: ${providerLabel}`;
  document.getElementById('module').value = value.pkcs11Module || '';
  document.getElementById('label').value = value.pkcs11Label || '';
  document.getElementById('autostart').checked = value.autostart !== false;
  renderOrigins(value.allowedOrigins || []);
}

async function load() {
  const value = await window.saruBridge.getSettings();
  render(value);
}

document.getElementById('save').addEventListener('click', async () => {
  const saved = await window.saruBridge.saveSettings({
    ...settings,
    pkcs11Module: document.getElementById('module').value,
    pkcs11Label: document.getElementById('label').value,
    autostart: document.getElementById('autostart').checked,
  });
  render(saved);
  const notice = document.getElementById('saved');
  notice.hidden = false;
  setTimeout(() => {
    notice.hidden = true;
  }, 2000);
});
document.getElementById('close').addEventListener('click', () => window.saruBridge.close());
void load();
