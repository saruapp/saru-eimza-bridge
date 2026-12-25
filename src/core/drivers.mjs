import { existsSync as fsExistsSync } from 'node:fs';

/**
 * Bilinen e-imza kart tipleri: PKCS#11 modül yol adayları ve resmî sürücü
 * indirme bağlantısı.
 *
 * Köprü sürücü DLL'lerini **bundle'lamaz** (lisans + mimari + bağımlılık);
 * kullanıcının makinesindeki bilinen yollarda arar, bulamazsa resmî
 * kaynağa yönlendirir. Windows ortam değişkenleri (`%SystemRoot%` vb.)
 * çalışma anında genişletilir.
 */
export const CARD_TYPES = [
  {
    id: 'akis',
    label: 'AKİS (TÜBİTAK Kamu SM)',
    downloadUrl:
      'https://kamusm.bilgem.tubitak.gov.tr/islemler/surucu_yukleme_servisi/',
    patterns: {
      win32: [
        '%SystemRoot%\\System32\\akisp11.dll',
        '%ProgramFiles%\\AKIS\\akisp11.dll',
        '%ProgramFiles%\\TUBITAK\\AKIS\\akisp11.dll',
        '%ProgramFiles%\\AKIS\\x64\\akisp11.dll',
        '%ProgramFiles(x86)%\\AKIS\\akisp11.dll',
        '%ProgramFiles(x86)%\\TUBITAK\\AKIS\\akisp11.dll',
      ],
      darwin: ['/usr/local/lib/libakisp11.dylib', '/Library/AKIS/libakisp11.dylib'],
      linux: [
        '/usr/lib/libakisp11.so',
        '/usr/local/lib/libakisp11.so',
        '/usr/lib/x86_64-linux-gnu/libakisp11.so',
        '/usr/lib64/libakisp11.so',
      ],
    },
  },
  {
    id: 'turktrust',
    label: 'TürkTrust',
    downloadUrl: 'https://www.turktrust.com.tr/kurulum-islemleri.html',
    patterns: {
      win32: [
        '%SystemRoot%\\System32\\bit4ipki.dll',
        '%SystemRoot%\\System32\\aetpkss1.dll',
      ],
      darwin: ['/Library/TurkTrust/libbit4ipki.dylib'],
      linux: ['/usr/lib/libbit4ipki.so', '/usr/lib64/libbit4ipki.so'],
    },
  },
  {
    id: 'etugra',
    label: 'E-Tuğra (SafeSign)',
    downloadUrl: 'https://helpdesk.e-tugra.com.tr/',
    patterns: {
      win32: [
        '%SystemRoot%\\System32\\siecap11.dll',
        '%SystemRoot%\\System32\\asepkcs.dll',
      ],
      darwin: ['/Library/E-Tugra/libsiecap11.dylib'],
      linux: ['/usr/lib/libsiecap11.so', '/usr/lib64/libsiecap11.so'],
    },
  },
  {
    id: 'safenet',
    label: 'SafeNet / Thales eToken',
    downloadUrl:
      'https://cpl.thalesgroup.com/access-management/safenet-authentication',
    patterns: {
      win32: [
        '%SystemRoot%\\System32\\eTPKCS11.dll',
        '%ProgramFiles%\\SafeNet\\Authentication\\eToken\\PKCS11\\eTPKCS11.dll',
      ],
      darwin: ['/usr/local/lib/libeTPkcs11.dylib'],
      linux: [
        '/usr/lib/libeTPkcs11.so',
        '/usr/lib64/libeTPkcs11.so',
        '/usr/lib/libeTPkcs11.so.1',
      ],
    },
  },
  {
    id: 'opensc',
    label: 'OpenSC (genel)',
    downloadUrl: 'https://github.com/OpenSC/OpenSC/releases/latest',
    patterns: {
      win32: [
        '%SystemRoot%\\System32\\opensc-pkcs11.dll',
        '%ProgramFiles%\\OpenSC Project\\OpenSC\\pkcs11\\opensc-pkcs11.dll',
      ],
      darwin: ['/Library/OpenSC/lib/opensc-pkcs11.so', '/usr/local/lib/opensc-pkcs11.so'],
      linux: [
        '/usr/lib/x86_64-linux-gnu/opensc-pkcs11.so',
        '/usr/lib64/pkcs11/opensc-pkcs11.so',
        '/usr/lib/pkcs11/opensc-pkcs11.so',
        '/usr/lib/opensc-pkcs11.so',
      ],
    },
  },
];

export const DEFAULT_CARD_TYPE_ID = 'akis';
export const CARD_TYPE_IDS = CARD_TYPES.map((item) => item.id);

/** Bozuk/eksik değerde varsayılan (AKİS) döner. */
export function normalizeCardTypeId(value) {
  return CARD_TYPE_IDS.includes(value) ? value : DEFAULT_CARD_TYPE_ID;
}

export function cardTypeById(id) {
  const normalized = normalizeCardTypeId(id);
  return CARD_TYPES.find((item) => item.id === normalized) ?? CARD_TYPES[0];
}

const WINDOWS_ENV_FALLBACKS = {
  systemroot: 'C:\\Windows',
  windir: 'C:\\Windows',
  programfiles: 'C:\\Program Files',
  'programfiles(x86)': 'C:\\Program Files (x86)',
  programw6432: 'C:\\Program Files',
  programdata: 'C:\\ProgramData',
};

/** Windows ortam değişkenlerini (%Ad%) büyük/küçük harf duyarsız genişletir. */
function expandWindowsEnv(pattern, env) {
  return pattern.replace(/%([^%]+)%/g, (_match, rawName) => {
    const name = String(rawName).trim();
    const lower = name.toLowerCase();
    const source = env && typeof env === 'object' ? env : {};
    let value;
    if (Object.prototype.hasOwnProperty.call(source, name)) value = source[name];
    else {
      const key = Object.keys(source).find((item) => item.toLowerCase() === lower);
      if (key) value = source[key];
    }
    if (value === undefined || value === null || value === '') {
      value = WINDOWS_ENV_FALLBACKS[lower] ?? '';
    }
    return String(value).replace(/[\\/]+$/, '');
  });
}

/** Seçili kart tipi için platforma uygun modül yolu adayları (genişletilmiş). */
export function candidatePaths(
  cardTypeId,
  { platform = process.platform, env = process.env } = {},
) {
  const cardType = cardTypeById(cardTypeId);
  const list = cardType.patterns[platform] ?? [];
  if (platform !== 'win32') return [...list];
  return list.map((pattern) => expandWindowsEnv(pattern, env));
}

/**
 * Bilinen yollarda PKCS#11 modülünü arar.
 *
 * @returns {{ cardTypeId: string, label: string, downloadUrl: string,
 *   candidates: string[], matches: string[], found: string | null }}
 *   `found`, ilk var olan yoldur (yoksa `null`).
 */
export function detectPkcs11Module({
  cardTypeId,
  platform = process.platform,
  env = process.env,
  existsSync = fsExistsSync,
} = {}) {
  const cardType = cardTypeById(cardTypeId);
  const candidates = candidatePaths(cardType.id, { platform, env });
  const matches = [];
  for (const candidate of candidates) {
    let exists = false;
    try {
      exists = Boolean(existsSync(candidate));
    } catch {
      exists = false;
    }
    if (exists) matches.push(candidate);
  }
  return {
    cardTypeId: cardType.id,
    label: cardType.label,
    downloadUrl: cardType.downloadUrl,
    candidates,
    matches,
    found: matches[0] ?? null,
  };
}
