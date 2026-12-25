#!/usr/bin/env node
/**
 * pkcs11js 2.1.7 yaması.
 *
 * pkcs11js'in `C_Initialize()` uygulaması, argümansız çağrıda bile boş bir
 * `CK_C_INITIALIZE_ARGS` struct'ının adresini gönderiyor (belgelenen davranışı
 * "NULL gönder" olsa da — upstream issue #114). AKİS `akisp11.dll` NULL dışı
 * argümanları `CKR_ARGUMENTS_BAD` (7) ile reddettiğinden `C_Initialize` hiç
 * başarılamıyor.
 *
 * Yama: argüman verilmediyse `nullptr`, verildiyse mevcut `pInitArgs` geçilir.
 * Kaynak yamalandıktan sonra native modül `npm rebuild pkcs11js` ile yeniden
 * derlenir (N-API; Node ve Electron'da ABI uyumlu).
 *
 * `pkcs11js` sürümü package.json'da sabit (2.1.7); desen bulunamazsa hata
 * verir (sessizce yamasız build oluşmasın).
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const file = join(root, 'node_modules', 'pkcs11js', 'src', 'pkcs11.cpp');

if (!existsSync(file)) {
  console.log('[patch-pkcs11js] node_modules/pkcs11js yok; atlandı.');
  process.exit(0);
}

const MARKER = '/* saru: no-arg -> NULL (AKİS) */';
const BROKEN = 'CK_RV rv = pkcs11->functionList->C_Initialize(pInitArgs);';
const PATCHED =
  'CK_RV rv = pkcs11->functionList->C_Initialize(' +
  '(argc > 0 && !is_empty(env, arg[0])) ? pInitArgs : nullptr); ' +
  MARKER;

const source = readFileSync(file, 'utf8');
if (source.includes(MARKER)) {
  console.log('[patch-pkcs11js] yama zaten uygulanmış; atlandı.');
  process.exit(0);
}
if (!source.includes(BROKEN)) {
  console.error(
    '[patch-pkcs11js] beklenen C_Initialize deseni bulunamadı. pkcs11js sürümü sabit mi (2.1.7)?',
  );
  process.exit(1);
}

writeFileSync(file, source.replace(BROKEN, PATCHED), 'utf8');
console.log('[patch-pkcs11js] pkcs11js C_Initialize yaması uygulandı.');

if (process.argv.includes('--skip-rebuild')) process.exit(0);
console.log('[patch-pkcs11js] pkcs11js yeniden derleniyor…');
execSync('npm rebuild pkcs11js', { cwd: root, stdio: 'inherit' });
