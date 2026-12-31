'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  Notification,
  ipcMain,
  shell,
} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PROTOCOL = 'saru-eimza';
const HOST = '127.0.0.1';
const PORT = Number(process.env.SARU_BRIDGE_PORT || 18725);
const IS_STORE = process.platform === 'win32' && process.windowsStore === true;
const APP_ICON = path.join(__dirname, '..', 'assets', 'icon.png');

let tray = null;
let server = null;
let settingsWindow = null;
let configPath = '';
let config = null;
let originPolicy = null;
let provider = {
  name: 'none',
  async listCertificates() {
    return [];
  },
  async sign() {
    throw new Error('PKCS#11 modülü ayarlanmamış. Ayarlar penceresinden AKİS/OpenSC modülünü seçin.');
  },
};

let loadConfig = null;
let saveConfig = null;
let createOriginPolicy = null;
let createBridgeServer = null;
let driversMod = null;

let signatureNode = null;
try {
  // Opsiyonel: yalnız PKCS#11 / dosya anahtarı sağlayıcısı için gerekir.
  signatureNode = require('js-udf-tools/signature-node');
} catch {
  signatureNode = null;
}

/* --------------------------------------------------------------------------
 * Pencere / IPC yardımcıları
 * -------------------------------------------------------------------------- */

function createAppWindow(htmlFile, { width = 460, height = 260, title, resizable = false } = {}) {
  const win = new BrowserWindow({
    width,
    height,
    title: title || 'Saru E-İmza Köprüsü',
    resizable,
    show: false,
    icon: APP_ICON,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.setMenuBarVisibility(false);
  void win.loadFile(path.join(__dirname, 'renderer', htmlFile));
  return win;
}

const PROMPT_TIMEOUT_MS = 120_000;

/**
 * Pencereyi gösterir; `ready-to-show` bazı ortamlarda (GPU/renderer gecikmesi)
 * hiç ateşlenmeyebileceği için `did-finish-load` sonrası da fallback yapar.
 * Böylece gizli kalan pencere PIN/onay akışını kilitlemez.
 */
function ensureWindowShown(win) {
  let shown = false;
  const show = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
    win.focus();
  };
  win.once('ready-to-show', show);
  win.webContents.once('did-finish-load', () => {
    setTimeout(show, 250);
  });
}

let consentChain = Promise.resolve();
function promptConsent(origin) {
  return new Promise((resolve) => {
    consentChain = consentChain
      .then(
        () =>
          new Promise((done) => {
            const win = createAppWindow('consent.html', {
              width: 470,
              height: 290,
              title: 'Saru E-İmza Köprüsü — Site İzni',
            });
            let settled = false;
            let timer = null;
            const finish = (allow) => {
              if (settled) return;
              settled = true;
              if (timer) clearTimeout(timer);
              pendingConsent = null;
              if (!win.isDestroyed()) win.close();
              done();
              resolve(Boolean(allow));
            };
            pendingConsent = { win, finish };
            ensureWindowShown(win);
            timer = setTimeout(() => finish(false), PROMPT_TIMEOUT_MS);
            win.webContents.once('did-finish-load', () => {
              if (!win.isDestroyed()) win.webContents.send('window-data', { origin });
            });
            win.webContents.once('render-process-gone', () => finish(false));
            win.webContents.once('did-fail-load', () => finish(false));
            win.on('closed', () => {
              if (!settled) {
                settled = true;
                if (timer) clearTimeout(timer);
                pendingConsent = null;
                resolve(false);
              }
            });
          }),
      )
      .catch(() => resolve(false));
  });
}

let pendingConsent = null;
let pendingPin = null;
let pinChain = Promise.resolve();
function promptPin({ origin, subject }) {
  return new Promise((resolve) => {
    pinChain = pinChain
      .then(
        () =>
          new Promise((done) => {
            const win = createAppWindow('pin.html', {
              width: 470,
              height: 320,
              title: 'Saru E-İmza Köprüsü — İmza Onayı',
            });
            let settled = false;
            let timer = null;
            const finish = (pin) => {
              if (settled) return;
              settled = true;
              if (timer) clearTimeout(timer);
              pendingPin = null;
              if (!win.isDestroyed()) win.close();
              done();
              resolve(typeof pin === 'string' ? pin : null);
            };
            pendingPin = { win, finish };
            ensureWindowShown(win);
            timer = setTimeout(() => finish(null), PROMPT_TIMEOUT_MS);
            win.webContents.once('did-finish-load', () => {
              if (!win.isDestroyed()) win.webContents.send('window-data', { origin, subject });
            });
            win.webContents.once('render-process-gone', () => finish(null));
            win.webContents.once('did-fail-load', () => finish(null));
            win.on('closed', () => {
              if (!settled) {
                settled = true;
                if (timer) clearTimeout(timer);
                pendingPin = null;
                resolve(null);
              }
            });
          }),
      )
      .catch(() => resolve(null));
  });
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = createAppWindow('settings.html', {
    width: 560,
    height: 560,
    title: 'Saru E-İmza Köprüsü — Ayarlar',
    resizable: true,
  });
  settingsWindow.setAlwaysOnTop(false);
  ensureWindowShown(settingsWindow);
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

/* --------------------------------------------------------------------------
 * Sağlayıcılar (PKCS#11 / dosya / yok)
 * -------------------------------------------------------------------------- */

function fileProviderFromEnv() {
  const certPath = process.env.SARU_BRIDGE_CERT;
  const keyPath = process.env.SARU_BRIDGE_KEY;
  if (!certPath || !keyPath || !signatureNode) return null;
  const certBytes = fs.readFileSync(certPath);
  const keyBytes = fs.readFileSync(keyPath);
  const signer = signatureNode.createFileSigner({
    certificate: new Uint8Array(certBytes),
    privateKey: new Uint8Array(keyBytes),
  });
  const { X509Certificate } = require('node:crypto');
  const x509 = new X509Certificate(certBytes);
  const entry = {
    id: 'file-1',
    subject: x509.subject,
    serialNumber: x509.serialNumber,
    certificate: new Uint8Array(certBytes),
  };
  return {
    name: 'file',
    async listCertificates() {
      return [entry];
    },
    async sign({ certificateId, data }) {
      if (certificateId && certificateId !== 'file-1') {
        throw new Error(`Sertifika bulunamadı: ${certificateId}`);
      }
      return signer.sign(data);
    },
  };
}

function pkcs11Provider(modulePath, label) {
  const base = { modulePath, ...(label ? { label } : {}) };
  const list = () => signatureNode.listPkcs11Certificates(base);
  return {
    name: 'pkcs11',
    listCertificates: list,
    async sign({ certificateId, hashAlgorithm, data, origin }) {
      const certificates = await list();
      const selected =
        certificates.find((item) => item.id === certificateId) || certificates[0];
      if (!selected) throw new Error('Kart takılı değil veya sertifika bulunamadı');
      const pin = await promptPin({
        origin: origin || 'Bilinmeyen uygulama',
        subject: selected.subject || selected.id,
      });
      if (pin === null) throw new Error('PIN iptal edildi');
      const signer = await signatureNode.createPkcs11Signer({
        ...base,
        certificateId: selected.id,
        hashAlgorithm,
        pin,
      });
      try {
        return await signer.sign(data);
      } finally {
        signer.close();
      }
    },
  };
}

function buildProvider() {
  if (config.pkcs11Module) {
    if (!signatureNode) {
      return {
        name: 'none',
        async listCertificates() {
          throw new Error('js-udf-tools/signature-node yüklenemedi; bağımlılıkları kurun.');
        },
        async sign() {
          throw new Error('js-udf-tools/signature-node yüklenemedi; bağımlılıkları kurun.');
        },
      };
    }
    return pkcs11Provider(config.pkcs11Module, config.pkcs11Label);
  }
  const fileProvider = fileProviderFromEnv();
  if (fileProvider) return fileProvider;
  return {
    name: 'none',
    async listCertificates() {
      return [];
    },
    async sign() {
      throw new Error(
        'PKCS#11 modülü ayarlanmamış. Ayarlar penceresinden AKİS/OpenSC modülünü seçin.',
      );
    },
  };
}

/* --------------------------------------------------------------------------
 * Autostart + protokol kaydı
 * -------------------------------------------------------------------------- */

function applyAutostart(enabled) {
  // MSIX uses the manifest StartupTask; Windows owns its on/off state.
  if (IS_STORE) return;
  try {
    if (process.platform === 'linux') {
      const dir = path.join(os.homedir(), '.config', 'autostart');
      const file = path.join(dir, 'saru-eimza-bridge.desktop');
      if (!enabled) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(dir, { recursive: true });
      const exec = app.isPackaged
        ? `"${process.execPath}"`
        : `"${process.execPath}" "${app.getAppPath()}"`;
      fs.writeFileSync(
        file,
        `[Desktop Entry]\nType=Application\nName=Saru E-İmza Köprüsü\nComment=UDF Editör e-imza köprüsü\nExec=${exec}\nX-GNOME-Autostart-enabled=true\n`,
        'utf8',
      );
    } else {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch {
    /* autostart yazılamadı; uygulama yine çalışır */
  }
}

function registerProtocol() {
  // Packaged protocol registration is declared in AppxManifest.xml.
  if (IS_STORE) return;
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
        path.resolve(process.argv[1]),
      ]);
    } else {
      app.setAsDefaultProtocolClient(PROTOCOL);
    }
  } catch {
    /* protokol kaydı başarısız; site yine de kurulu köprüye erişebilir */
  }
}

function handleProtocolUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(`${PROTOCOL}://`)) return;
  if (Notification.isSupported()) {
    new Notification({
      title: 'Saru E-İmza Köprüsü',
      body: 'Köprü hazır. Tarayıcıya dönüp imzalayabilirsiniz.',
    }).show();
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
  }
}

function protocolUrlFromArgv(argv) {
  if (!Array.isArray(argv)) return undefined;
  return argv.find(
    (arg) => typeof arg === 'string' && arg.startsWith(`${PROTOCOL}://`),
  );
}

/* --------------------------------------------------------------------------
 * Tray + IPC
 * -------------------------------------------------------------------------- */

function statusText() {
  const names = { pkcs11: 'Akıllı kart (PKCS#11)', file: 'Dosya anahtarı', none: 'Yapılandırılmadı' };
  return `Sağlayıcı: ${names[provider.name] || provider.name}`;
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(`Saru E-İmza Köprüsü — http://${HOST}:${PORT} · ${statusText()}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Saru E-İmza Köprüsü`, enabled: false },
      { label: statusText(), enabled: false },
      { type: 'separator' },
      { label: 'Ayarlar…', click: openSettingsWindow },
      {
        label: 'Köprüyü test et',
        click: () => {
          void shell.openExternal(`http://${HOST}:${PORT}/health`);
        },
      },
      { type: 'separator' },
      { label: 'Çıkış', click: () => app.quit() },
    ]),
  );
}

function settingsPayload() {
  return {
    ...config,
    allowedOrigins: originPolicy.list(),
    bridgeUrl: `http://${HOST}:${PORT}`,
    providerName: provider.name,
    startupManagedByWindows: IS_STORE,
    port: PORT,
    cardTypes: driversMod.CARD_TYPES.map(({ id, label, downloadUrl }) => ({
      id,
      label,
      downloadUrl,
    })),
  };
}

function setupIpc() {
  ipcMain.on('consent-respond', (event, allow) => {
    if (pendingConsent && pendingConsent.win.webContents === event.sender) {
      pendingConsent.finish(Boolean(allow));
    }
  });
  ipcMain.on('pin-submit', (event, pin) => {
    if (pendingPin && pendingPin.win.webContents === event.sender) {
      pendingPin.finish(typeof pin === 'string' ? pin : null);
    }
  });
  ipcMain.on('pin-cancel', (event) => {
    if (pendingPin && pendingPin.win.webContents === event.sender) {
      pendingPin.finish(null);
    }
  });
  ipcMain.on('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
  });
  ipcMain.handle('settings:get', () => settingsPayload());
  ipcMain.handle('settings:save', (_event, value) => {
    const next = {
      pkcs11Module:
        typeof value?.pkcs11Module === 'string' ? value.pkcs11Module : '',
      pkcs11Label: typeof value?.pkcs11Label === 'string' ? value.pkcs11Label : '',
      cardType: typeof value?.cardType === 'string' ? value.cardType : config.cardType,
      autostart: IS_STORE ? config.autostart : value?.autostart !== false,
      allowedOrigins: Array.isArray(value?.allowedOrigins)
        ? value.allowedOrigins
        : originPolicy.list(),
    };
    config = saveConfig(configPath, next);
    originPolicy.setAll(config.allowedOrigins);
    applyAutostart(config.autostart);
    provider = buildProvider();
    refreshTray();
    return settingsPayload();
  });
  ipcMain.handle('settings:detect', (_event, cardTypeId) =>
    driversMod.detectPkcs11Module({
      cardTypeId:
        typeof cardTypeId === 'string' && cardTypeId ? cardTypeId : config.cardType,
    }),
  );
  ipcMain.handle('settings:open-startup', async () => {
    if (!IS_STORE) return false;
    await shell.openExternal('ms-settings:startupapps');
    return true;
  });
  ipcMain.handle('shell:open-external', async (_event, url) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });
}

/* --------------------------------------------------------------------------
 * Başlatma
 * -------------------------------------------------------------------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const url = protocolUrlFromArgv(argv);
    if (url) handleProtocolUrl(url);
    else openSettingsWindow();
  });
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleProtocolUrl(url);
  });

  app.whenReady().then(async () => {
    if (!IS_STORE) app.setAppUserModelId('tech.saruapp.eimza-bridge');
    const coreDir = path.join(__dirname, 'core');
    const configMod = await import(pathToFileURL(path.join(coreDir, 'config.mjs')).href);
    const originMod = await import(pathToFileURL(path.join(coreDir, 'origin-policy.mjs')).href);
    const serverMod = await import(pathToFileURL(path.join(coreDir, 'bridge-server.mjs')).href);
    driversMod = await import(pathToFileURL(path.join(coreDir, 'drivers.mjs')).href);
    loadConfig = configMod.loadConfig;
    saveConfig = configMod.saveConfig;
    createOriginPolicy = originMod.createOriginPolicy;
    createBridgeServer = serverMod.createBridgeServer;

    configPath = path.join(app.getPath('userData'), 'config.json');
    config = loadConfig(configPath);
    originPolicy = createOriginPolicy({ allowed: config.allowedOrigins });
    provider = buildProvider();

    registerProtocol();
    applyAutostart(config.autostart);
    setupIpc();

    const dynamicProvider = {
      get name() {
        return provider.name;
      },
      listCertificates() {
        return provider.listCertificates();
      },
      sign(input) {
        return provider.sign(input);
      },
    };

    server = createBridgeServer({
      provider: dynamicProvider,
      originPolicy,
      approveOrigin: promptConsent,
      version: app.getVersion(),
      host: HOST,
      port: PORT,
    });
    await new Promise((resolve) => {
      server.once('error', () => resolve());
      server.listen(PORT, HOST, () => resolve());
    });

    const iconPath = path.join(__dirname, '..', 'assets', 'tray.png');
    const image = nativeImage.createFromPath(iconPath);
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
    tray.on('click', openSettingsWindow);
    refreshTray();

    const launchUrl = protocolUrlFromArgv(process.argv);
    if (launchUrl) handleProtocolUrl(launchUrl);

    // İlk açılış / yapılandırılmamış kurulum: pencereyi sessizce tepside
    // bırakma, Ayarlar penceresini aç (kart tipi + tarama + sürücü bağlantısı).
    const hasFileProvider = Boolean(
      process.env.SARU_BRIDGE_CERT && process.env.SARU_BRIDGE_KEY,
    );
    if (!config.pkcs11Module && !hasFileProvider) {
      openSettingsWindow();
    }
  });

  app.on('window-all-closed', () => {
    /* Tepside çalışmaya devam et (pencere kapanınca uygulama kapanmaz). */
  });

  app.on('before-quit', () => {
    if (server) {
      try {
        server.close();
      } catch {
        /* yoksay */
      }
    }
  });
}
