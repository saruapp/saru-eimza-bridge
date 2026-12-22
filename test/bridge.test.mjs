import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X509Certificate, verify } from 'node:crypto';
import { createBridgeServer } from '../src/core/bridge-server.mjs';
import { createOriginPolicy } from '../src/core/origin-policy.mjs';
import { createFileProvider } from '../src/core/file-provider.mjs';

const fixture = (name) =>
  readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url));

async function start(overrides = {}) {
  const provider = overrides.provider ?? createFileProvider({
    certificate: fixture('signer.der'),
    privateKey: fixture('signer-key.p8'),
  });
  const originPolicy = overrides.originPolicy ?? createOriginPolicy();
  const server = createBridgeServer({ provider, originPolicy, ...overrides });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, provider, originPolicy };
}

test('sağlık, sertifika listesi ve imza (file provider, DER imza doğrulanır)', async (t) => {
  const { server, base } = await start();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.name, 'saru-eimza-bridge');
  assert.equal(health.provider, 'file');

  const certs = await (await fetch(`${base}/certificates`)).json();
  assert.equal(certs.certificates.length, 1);
  assert.equal(certs.certificates[0].id, 'file-1');
  assert.equal(
    certs.certificates[0].certificate,
    Buffer.from(fixture('signer.der')).toString('base64'),
  );

  const data = Buffer.from('signedAttrs DER örneği');
  const signResponse = await fetch(`${base}/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({
      certificateId: 'file-1',
      hashAlgorithm: 'SHA-384',
      data: data.toString('base64'),
    }),
  });
  assert.equal(signResponse.status, 200);
  const { signature } = await signResponse.json();
  const sig = Buffer.from(signature, 'base64');
  const cert = new X509Certificate(fixture('signer.der'));
  // ECDSA imzası DER (SEQUENCE{INTEGER,INTEGER}) döner.
  assert.equal(sig[0], 0x30);
  assert.equal(verify('sha384', data, cert.publicKey, sig), true);
});

test('hata yolları: bilinmeyen sertifika, bozuk JSON, eksik alan, desteklenmeyen hash, 404', async (t) => {
  const { server, base } = await start();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const data = Buffer.from('x').toString('base64');
  const unknown = await fetch(`${base}/sign`, {
    method: 'POST',
    body: JSON.stringify({ certificateId: 'yok', hashAlgorithm: 'SHA-384', data }),
  });
  assert.equal(unknown.status, 400);

  const badJson = await fetch(`${base}/sign`, { method: 'POST', body: '{' });
  assert.equal(badJson.status, 400);

  const missing = await fetch(`${base}/sign`, { method: 'POST', body: '{}' });
  assert.equal(missing.status, 400);

  const badHash = await fetch(`${base}/sign`, {
    method: 'POST',
    body: JSON.stringify({ certificateId: 'file-1', hashAlgorithm: 'MD5', data }),
  });
  assert.equal(badHash.status, 400);

  const notFound = await fetch(`${base}/yok`);
  assert.equal(notFound.status, 404);
});

test('origin onayı: bilinmeyen site approveOrigin çağrılır; onaylanınca izinli listeye eklenir', async (t) => {
  const origin = 'https://editor.saruapp.tech';
  const seen = [];
  const originPolicy = createOriginPolicy();
  const { server, base } = await start({
    originPolicy,
    approveOrigin: async (value) => {
      seen.push(value);
      return true;
    },
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const headers = { Origin: origin };
  const certs = await fetch(`${base}/certificates`, { headers });
  assert.equal(certs.status, 200);
  assert.equal(certs.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(seen, [origin]);
  assert.deepEqual(originPolicy.list(), [origin]);

  // İkinci istekte onay tekrar sorulmaz.
  const again = await fetch(`${base}/certificates`, { headers });
  assert.equal(again.status, 200);
  assert.deepEqual(seen, [origin]);
});

test('origin reddedilirse 403 origin-denied döner; onaysız origin 403', async (t) => {
  const denied = await start({ approveOrigin: async () => false });
  t.after(() => new Promise((resolve) => denied.server.close(resolve)));
  const response = await fetch(`${denied.base}/certificates`, {
    headers: { Origin: 'https://kotu.site' },
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'origin-denied');

  const noApprover = await start();
  t.after(() => new Promise((resolve) => noApprover.server.close(resolve)));
  const forbidden = await fetch(`${noApprover.base}/certificates`, {
    headers: { Origin: 'https://kotu.site' },
  });
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error, 'origin-not-allowed');
});

test('izinli origin listeden çıkarılabilir (originPolicy.remove)', async (t) => {
  const origin = 'https://editor.saruapp.tech';
  const originPolicy = createOriginPolicy({ allowed: [origin] });
  const { server, base } = await start({
    originPolicy,
    approveOrigin: async () => false,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const ok = await fetch(`${base}/health`, { headers: { Origin: origin } });
  assert.equal(ok.status, 200);
  originPolicy.remove(origin);
  const denied = await fetch(`${base}/certificates`, { headers: { Origin: origin } });
  assert.equal(denied.status, 403);
});
