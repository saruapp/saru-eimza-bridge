import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const pkg = JSON.parse(read('package.json'));

/** Store identity must match Partner Center, and the full-trust bridge retains its protocol. */
test('Store identity, protocol and startup extension are configured', () => {
  const { msix, protocols } = pkg.build;
  assert.equal(msix.identityName, 'Saruapp.SARUE-mzaKprs');
  assert.equal(msix.publisher, 'CN=0662125C-C775-4980-96C9-2AC499B68664');
  assert.equal(msix.publisherDisplayName, 'Saruapp');
  assert.deepEqual(msix.languages, ['tr-TR']);
  assert.equal(msix.createMsixupload, true);
  assert.equal(msix.addAutoLaunchExtension, true);
  assert.ok(protocols.some(({ schemes }) => schemes.includes('saru-eimza')));
});

/** MSIX leaves Windows in charge of startup and protocol; standalone installs keep their existing registration. */
test('Windows registration and startup control respect the package type', async () => {
  for (const windowsStore of [true, false]) {
    const calls = [];
    const handlers = new Map();
    const app = {
      requestSingleInstanceLock: () => false,
      quit() {},
      setLoginItemSettings: ({ openAtLogin }) => calls.push(`startup:${openAtLogin}`),
      setAsDefaultProtocolClient: (protocol) => calls.push(`protocol:${protocol}`),
    };
    const electron = {
      app,
      shell: { openExternal: async (url) => calls.push(url) },
      ipcMain: { on() {}, handle: (name, callback) => handlers.set(name, callback) },
    };
    const require = createRequire(import.meta.url);
    runInNewContext(`${read('src/main.cjs')}\napplyAutostart(false); registerProtocol(); setupIpc();`, {
      require: (name) => name === 'electron' ? electron : require(name),
      process: { platform: 'win32', windowsStore, env: {} },
      __dirname: fileURLToPath(new URL('src/', root)),
    });
    assert.equal(await handlers.get('settings:open-startup')(), windowsStore);
    assert.deepEqual(calls, windowsStore
      ? ['ms-settings:startupapps']
      : ['startup:false', 'protocol:saru-eimza']);
  }
});

/** The same brand is supplied to Electron, the tray and all required Store tiles. */
test('Store and runtime icon assets are correctly sized PNG files', () => {
  for (const [name, width, height = width] of [
    ['assets/icon.png', 512], ['assets/tray.png', 32],
    ['build/appx/StoreLogo.png', 50], ['build/appx/Square44x44Logo.png', 44],
    ['build/appx/Square150x150Logo.png', 150], ['build/appx/Wide310x150Logo.png', 310, 150],
  ]) {
    const png = read(name);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name);
    assert.equal(png.readUInt32BE(16), width, name);
    assert.equal(png.readUInt32BE(20), height, name);
  }
  assert.equal(pkg.build.win.icon, 'assets/icon.ico');
  assert.equal(read('assets/icon.ico').readUInt16LE(2), 1);
});
