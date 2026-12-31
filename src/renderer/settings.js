let settings = null;
let cardTypes = [];

function selectedCardType() {
  const select = document.getElementById('cardType');
  return cardTypes.find((item) => item.id === select.value) ?? cardTypes[0] ?? null;
}

function renderWarning(modulePath) {
  document.getElementById('setupWarning').hidden = Boolean(modulePath);
}

function renderScanResult(message, tone) {
  const el = document.getElementById('scanResult');
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'hint';
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.className = tone === 'error' ? 'error' : 'hint';
}

function updateDownloadLabel() {
  const cardType = selectedCardType();
  const button = document.getElementById('download');
  button.textContent = cardType ? `Sürücüyü indir (${cardType.label})` : 'Sürücüyü indir';
  button.disabled = !cardType;
}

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

function renderCardTypeOptions(value) {
  const select = document.getElementById('cardType');
  select.innerHTML = '';
  for (const cardType of cardTypes) {
    const option = document.createElement('option');
    option.value = cardType.id;
    option.textContent = cardType.label;
    select.append(option);
  }
  if (cardTypes.some((item) => item.id === value)) select.value = value;
  updateDownloadLabel();
}

function render(value) {
  settings = value;
  cardTypes = Array.isArray(value.cardTypes) ? value.cardTypes : [];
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
  document.getElementById('autostartLocal').hidden = value.startupManagedByWindows === true;
  document.getElementById('autostartStore').hidden = value.startupManagedByWindows !== true;
  renderCardTypeOptions(value.cardType || '');
  renderWarning(value.pkcs11Module);
  renderOrigins(value.allowedOrigins || []);
}

async function scanModule({ silentWhenFound = false } = {}) {
  const cardType = selectedCardType();
  if (!cardType) return;
  renderScanResult('Taranıyor…', 'hint');
  const result = await window.saruBridge.detectModule(cardType.id);
  if (result && result.found) {
    document.getElementById('module').value = result.found;
    renderWarning(result.found);
    renderScanResult(`Bulundu: ${result.found}`, 'hint');
    return;
  }
  if (!result || !result.found) {
    if (silentWhenFound) {
      renderScanResult('');
      return;
    }
    renderScanResult(
      `${cardType.label} modülü bilinen yollarda bulunamadı. "Sürücüyü indir" ile resmî kurulumu yapıp tekrar tarayın.`,
      'error',
    );
  }
}

async function load() {
  const value = await window.saruBridge.getSettings();
  render(value);
  // Modül boşsa açılışta bir kez sessizce tara; bulursa yolu doldur.
  if (!value.pkcs11Module && cardTypes.length > 0) {
    await scanModule({ silentWhenFound: true });
  }
}

document.getElementById('cardType').addEventListener('change', () => {
  updateDownloadLabel();
  renderScanResult('');
});

document.getElementById('scan').addEventListener('click', () => {
  void scanModule();
});

document.getElementById('download').addEventListener('click', async () => {
  const cardType = selectedCardType();
  if (!cardType) return;
  await window.saruBridge.openExternal(cardType.downloadUrl);
});

document.getElementById('save').addEventListener('click', async () => {
  const saved = await window.saruBridge.saveSettings({
    ...settings,
    pkcs11Module: document.getElementById('module').value,
    pkcs11Label: document.getElementById('label').value,
    cardType: document.getElementById('cardType').value,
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
document.getElementById('startupSettings').addEventListener('click', () => window.saruBridge.openStartupSettings());
void load();
