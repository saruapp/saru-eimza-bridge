import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_CARD_TYPE_ID, normalizeCardTypeId } from './drivers.mjs';
import { normalizeOrigin } from './origin-policy.mjs';

export const DEFAULT_CONFIG = {
  pkcs11Module: '',
  pkcs11Label: '',
  cardType: DEFAULT_CARD_TYPE_ID,
  autostart: true,
  allowedOrigins: [],
};

function sanitize(input) {
  const value = input && typeof input === 'object' ? input : {};
  return {
    pkcs11Module:
      typeof value.pkcs11Module === 'string' ? value.pkcs11Module.trim() : '',
    pkcs11Label:
      typeof value.pkcs11Label === 'string' ? value.pkcs11Label.trim() : '',
    cardType: normalizeCardTypeId(value.cardType),
    autostart: value.autostart !== false,
    allowedOrigins: Array.isArray(value.allowedOrigins)
      ? [
          ...new Set(
            value.allowedOrigins
              .map(normalizeOrigin)
              .filter(Boolean),
          ),
        ]
      : [],
  };
}

export function loadConfig(path) {
  try {
    return sanitize(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(path, config) {
  const clean = sanitize(config);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(clean, null, 2)}\n`, 'utf8');
  return clean;
}
