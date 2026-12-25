import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_TYPES,
  DEFAULT_CARD_TYPE_ID,
  candidatePaths,
  detectPkcs11Module,
  normalizeCardTypeId,
} from '../src/core/drivers.mjs';

test('kart tipleri: AKİS varsayılan, tüm resmî bağlantılar https', () => {
  assert.equal(DEFAULT_CARD_TYPE_ID, 'akis');
  assert.ok(CARD_TYPES.length >= 5);
  assert.ok(CARD_TYPES.some((item) => item.id === 'akis'));
  assert.ok(CARD_TYPES.some((item) => item.id === 'opensc'));
  for (const item of CARD_TYPES) {
    assert.match(item.downloadUrl, /^https:\/\//);
    assert.ok(item.label.length > 0);
  }
});

test('candidatePaths: Windows ortam değişkenleri büyük/küçük harf duyarsız genişler', () => {
  const env = {
    SystemRoot: 'D:\\Win',
    ProgramFiles: 'D:\\PF',
    'ProgramFiles(x86)': 'D:\\PF86',
  };
  const paths = candidatePaths('akis', { platform: 'win32', env });
  assert.equal(paths[0], 'D:\\Win\\System32\\akisp11.dll');
  assert.ok(paths.includes('D:\\PF\\AKIS\\akisp11.dll'));
  assert.ok(paths.includes('D:\\PF86\\AKIS\\akisp11.dll'));

  const ci = candidatePaths('akis', { platform: 'win32', env: { SYSTEMROOT: 'E:\\W' } });
  assert.equal(ci[0], 'E:\\W\\System32\\akisp11.dll');

  const fallback = candidatePaths('akis', { platform: 'win32', env: {} });
  assert.equal(fallback[0], 'C:\\Windows\\System32\\akisp11.dll');
});

test('candidatePaths: platforma uygun yollar ve bilinmeyen tip AKİS’e düşer', () => {
  const linux = candidatePaths('opensc', { platform: 'linux' });
  assert.ok(linux.includes('/usr/lib/x86_64-linux-gnu/opensc-pkcs11.so'));
  const mac = candidatePaths('akis', { platform: 'darwin' });
  assert.ok(mac.includes('/usr/local/lib/libakisp11.dylib'));
  const unknown = candidatePaths('bilinmeyen', { platform: 'win32', env: {} });
  assert.equal(unknown[0], 'C:\\Windows\\System32\\akisp11.dll');
});

test('detectPkcs11Module: ilk var olan yolu bulur, yoksa found=null döner', () => {
  const existing = new Set(['D:\\PF\\TUBITAK\\AKIS\\akisp11.dll']);
  const result = detectPkcs11Module({
    cardTypeId: 'akis',
    platform: 'win32',
    env: { SystemRoot: 'D:\\Win', ProgramFiles: 'D:\\PF', 'ProgramFiles(x86)': 'D:\\PF86' },
    existsSync: (path) => existing.has(path),
  });
  assert.equal(result.found, 'D:\\PF\\TUBITAK\\AKIS\\akisp11.dll');
  assert.equal(result.matches.length, 1);
  assert.equal(result.cardTypeId, 'akis');
  assert.match(result.downloadUrl, /^https:\/\//);

  const none = detectPkcs11Module({
    cardTypeId: 'opensc',
    platform: 'linux',
    existsSync: () => false,
  });
  assert.equal(none.found, null);
  assert.deepEqual(none.matches, []);
  assert.ok(none.candidates.length > 0);
});

test('detectPkcs11Module: existsSync hatası taramayı bozmaz', () => {
  const result = detectPkcs11Module({
    cardTypeId: 'akis',
    platform: 'linux',
    existsSync: () => {
      throw new Error('EACCES');
    },
  });
  assert.equal(result.found, null);
  assert.deepEqual(result.matches, []);
});
