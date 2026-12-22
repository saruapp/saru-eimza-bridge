#!/usr/bin/env node
/**
 * Saru E-İmza Köprüsü — Electron'suz geliştirme/CLI sunucusu (dosya anahtarı).
 * Gerçek akıllı kart için Electron uygulamasını çalıştırın (`npm start`).
 *
 * Kullanım:
 *   node bin/saru-eimza-bridge.mjs --cert signer.der --key signer-key.p8 \
 *     [--port 18725] [--host 127.0.0.1] [--allow http://localhost:3100]
 */
import { readFileSync } from 'node:fs';
import {
  BRIDGE_NAME,
  createBridgeServer,
} from '../src/core/bridge-server.mjs';
import { createOriginPolicy } from '../src/core/origin-policy.mjs';
import { createFileProvider } from '../src/core/file-provider.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index !== -1 ? args[index + 1] : undefined;
};

const certPath = option('--cert');
const keyPath = option('--key');
const host = option('--host') ?? '127.0.0.1';
const port = Number(option('--port') ?? '18725');
const allowed = (option('--allow') ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

if (!certPath || !keyPath) {
  console.error(
    'Kullanım: --cert <der> --key <pkcs8-der> [--port 18725] [--host 127.0.0.1] [--allow <origin,...>]',
  );
  process.exit(2);
}

const provider = createFileProvider({
  certificate: readFileSync(certPath),
  privateKey: readFileSync(keyPath),
});
const originPolicy = createOriginPolicy({ allowed });

const server = createBridgeServer({
  provider,
  originPolicy,
  host,
  port,
});
server.listen(port, host, () => {
  console.log(`${BRIDGE_NAME} hazır: http://${host}:${port} (provider: ${provider.name})`);
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
