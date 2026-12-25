import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOriginPolicy, normalizeOrigin } from '../src/core/origin-policy.mjs';
import { DEFAULT_CONFIG, loadConfig, saveConfig } from '../src/core/config.mjs';

test('normalizeOrigin geçerli origin döndürür, geçersizleri boş bırakır', () => {
  assert.equal(normalizeOrigin('https://editor.saruapp.tech/path?x=1'), 'https://editor.saruapp.tech');
  assert.equal(normalizeOrigin('http://localhost:3100'), 'http://localhost:3100');
  assert.equal(normalizeOrigin('not-a-url'), undefined);
  assert.equal(normalizeOrigin('null'), undefined);
  assert.equal(normalizeOrigin(undefined), undefined);
});

test('origin policy: origin başlığı yoksa serbest, bilinmeyen origin reddedilir', () => {
  const policy = createOriginPolicy({ allowed: ['https://editor.saruapp.tech/'] });
  assert.equal(policy.isAllowed(undefined), true);
  assert.equal(policy.isAllowed('https://editor.saruapp.tech'), true);
  assert.equal(policy.isAllowed('https://kotu.site'), false);
  assert.equal(policy.isAllowed('null'), true);

  policy.allow('https://yeni.site');
  assert.deepEqual(policy.list().sort(), [
    'https://editor.saruapp.tech',
    'https://yeni.site',
  ]);
  policy.remove('https://editor.saruapp.tech');
  assert.equal(policy.isAllowed('https://editor.saruapp.tech'), false);
  policy.setAll(['https://a.site', 'geçersiz']);
  assert.deepEqual(policy.list(), ['https://a.site']);
});

test('config: kaydet/yükle, bozuk dosyada varsayılan, alanları temizler', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saru-bridge-'));
  const path = join(dir, 'nested', 'config.json');
  assert.deepEqual(loadConfig(path), DEFAULT_CONFIG);

  const saved = saveConfig(path, {
    pkcs11Module: '  /usr/lib/opensc-pkcs11.so  ',
    pkcs11Label: ' AKIS ',
    autostart: false,
    allowedOrigins: ['https://editor.saruapp.tech/', 'bozuk', 'https://editor.saruapp.tech'],
  });
  assert.deepEqual(saved, {
    pkcs11Module: '/usr/lib/opensc-pkcs11.so',
    pkcs11Label: 'AKIS',
    cardType: 'akis',
    autostart: false,
    allowedOrigins: ['https://editor.saruapp.tech'],
  });
  assert.deepEqual(loadConfig(path), saved);

  const withType = saveConfig(path, {
    ...saved,
    cardType: 'opensc',
  });
  assert.equal(withType.cardType, 'opensc');
  const invalidType = saveConfig(path, { ...saved, cardType: 'bozuk' });
  assert.equal(invalidType.cardType, 'akis');

  writeFileSync(path, '{bozuk json', 'utf8');
  assert.deepEqual(loadConfig(path), DEFAULT_CONFIG);

  saveConfig(path, { ...DEFAULT_CONFIG, allowedOrigins: [] });
  assert.match(readFileSync(path, 'utf8'), /"allowedOrigins": \[\]/);
});
