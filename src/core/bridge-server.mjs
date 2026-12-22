import { createServer } from 'node:http';
import { createOriginPolicy } from './origin-policy.mjs';

export const BRIDGE_NAME = 'saru-eimza-bridge';
export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_PORT = 18725;

const HASH_ALGORITHMS = new Set(['SHA-256', 'SHA-384', 'SHA-512']);
const MAX_BODY_BYTES = 1024 * 1024;

function base64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(value) {
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  };
}

function json(response, status, payload, requestOrigin) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...corsHeaders(requestOrigin),
  });
  response.end(body);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('İstek gövdesi çok büyük'), { status: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function errorStatus(message) {
  if (/çok büyük/i.test(message)) return 413;
  if (/bulunamadı|desteklenmeyen|zorunlu|geçersiz|boş|PIN gerekli|ayarlanmamış/i.test(message)) {
    return 400;
  }
  return 403;
}

/**
 * Yerel köprü HTTP sunucusu (SPEC docs/E_IMZA.md §4).
 *
 * - `GET /health`
 * - `GET /certificates` → `{ certificates: [{ id, subject?, serialNumber?, certificate }] }`
 * - `POST /sign` `{ certificateId, hashAlgorithm, data }` → `{ signature }`
 *
 * Tarayıcı isteklerinde `Origin` başlığı varsa ve `originPolicy`'de yoksa
 * `approveOrigin(origin)` çağrılır (Electron'da onay penceresi). Origin
 * başlığı olmayan istekler (CLI/aynı makine) serbesttir.
 */
export function createBridgeServer({
  provider,
  originPolicy,
  approveOrigin,
  version = '0.1.0',
  host = DEFAULT_BRIDGE_HOST,
  port = DEFAULT_BRIDGE_PORT,
}) {
  const policy = originPolicy ?? createOriginPolicy();
  const pendingConsents = new Map();

  async function ensureOrigin(request, response, requestOrigin) {
    const origin = request.headers.origin;
    if (!origin || policy.isAllowed(origin)) return true;
    if (!approveOrigin) {
      json(response, 403, { error: 'origin-not-allowed', origin }, requestOrigin);
      return false;
    }
    let pending = pendingConsents.get(origin);
    if (!pending) {
      pending = Promise.resolve()
        .then(() => approveOrigin(origin))
        .then((approved) => {
          if (approved) policy.allow(origin);
          return Boolean(approved);
        })
        .catch(() => false)
        .finally(() => pendingConsents.delete(origin));
      pendingConsents.set(origin, pending);
    }
    const approved = await pending;
    if (!approved) {
      json(response, 403, { error: 'origin-denied', origin }, requestOrigin);
      return false;
    }
    return true;
  }

  const server = createServer(async (request, response) => {
    const requestOrigin = request.headers.origin;
    try {
      const url = new URL(request.url ?? '/', `http://${host}:${port}`);
      if (request.method === 'OPTIONS') {
        response.writeHead(204, corsHeaders(requestOrigin));
        response.end();
        return;
      }
      if (request.method === 'GET' && url.pathname === '/health') {
        json(
          response,
          200,
          {
            ok: true,
            name: BRIDGE_NAME,
            version,
            provider: provider.name,
          },
          requestOrigin,
        );
        return;
      }
      if (request.method === 'GET' && url.pathname === '/certificates') {
        if (!(await ensureOrigin(request, response, requestOrigin))) return;
        const certificates = await provider.listCertificates();
        json(
          response,
          200,
          {
            certificates: certificates.map((item) => ({
              id: item.id,
              ...(item.subject ? { subject: item.subject } : {}),
              ...(item.serialNumber ? { serialNumber: item.serialNumber } : {}),
              certificate: base64(item.certificate),
            })),
          },
          requestOrigin,
        );
        return;
      }
      if (request.method === 'POST' && url.pathname === '/sign') {
        if (!(await ensureOrigin(request, response, requestOrigin))) return;
        let payload;
        try {
          payload = JSON.parse(await readBody(request));
        } catch (error) {
          const status = error?.status === 413 ? 413 : 400;
          json(response, status, { error: 'Geçersiz JSON' }, requestOrigin);
          return;
        }
        const certificateId =
          typeof payload?.certificateId === 'string' ? payload.certificateId : '';
        const hashAlgorithm =
          typeof payload?.hashAlgorithm === 'string'
            ? payload.hashAlgorithm
            : 'SHA-384';
        const data = typeof payload?.data === 'string' ? payload.data : '';
        if (!certificateId || !data) {
          json(
            response,
            400,
            { error: 'certificateId ve data zorunlu' },
            requestOrigin,
          );
          return;
        }
        if (!HASH_ALGORITHMS.has(hashAlgorithm)) {
          json(
            response,
            400,
            { error: `Desteklenmeyen özet algoritması: ${hashAlgorithm}` },
            requestOrigin,
          );
          return;
        }
        try {
          const signature = await provider.sign({
            certificateId,
            hashAlgorithm,
            data: fromBase64(data),
            origin: requestOrigin,
          });
          json(response, 200, { signature: base64(signature) }, requestOrigin);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'İmzalama başarısız';
          json(response, errorStatus(message), { error: message }, requestOrigin);
        }
        return;
      }
      json(response, 404, { error: 'Bulunamadı' }, requestOrigin);
    } catch (error) {
      if (response.headersSent) return;
      json(
        response,
        500,
        { error: error instanceof Error ? error.message : 'Köprü hatası' },
        requestOrigin,
      );
    }
  });

  return server;
}
