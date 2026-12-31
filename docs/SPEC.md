# Saru E-İmza Köprüsü — Protokol ve Güvenlik SPEC'i

Bu doküman köprünün kendi kendine yeterli teknik özetidir: HTTP protokolü,
origin izni, PIN akışı, sağlayıcılar, ayarlar ve dağıtım.

## 1. Amaç ve kapsam

Tarayıcıdaki bir web uygulamasının (öncelikle UDF Editör) bilgisayardaki
**akıllı kart / USB token** ile nitelikli elektronik imza atmasını sağlar.
Köprü `127.0.0.1:18725` üzerinde dinler; **PIN ve özel anahtar köprüden dışarı
çıkmaz**, tarayıcı yalnız imzalanacak DER baytlarını gönderir.

```
UDF Editör (tarayıcı)
  → http://127.0.0.1:18725/certificates   (sertifika listesi)
  → http://127.0.0.1:18725/sign           (signedAttrs DER → imza)
        ↑
Saru E-İmza Köprüsü (bu uygulama)
  → ilk kullanımda site (origin) onayı sorar, kalıcı izin listesi tutar
  → imza sırasında kendi penceresinde PIN sorar (PIN tarayıcıya gitmez)
  → PKCS#11 (AKİS / OpenSC / SafeNet sürücüsü) ile kartı imzalar
```

Kapsam dışı: sunucu HSM'i, zaman damgası, OCSP/CRL, mobil imza (MSS).

## 2. HTTP protokolü (`127.0.0.1:18725`)

Port `SARU_BRIDGE_PORT` ile değiştirilebilir. Yanıtlar JSON'dur; CORS yalnız
isteği yapan `Origin`'i yansıtır.

| İstek | Yanıt |
|---|---|
| `GET /health` | `{ ok: true, name: "saru-eimza-bridge", version, provider }` |
| `GET /certificates` | `{ certificates: [{ id, subject?, serialNumber?, certificate: base64(DER) }] }` |
| `POST /sign` | Gövde: `{ certificateId, hashAlgorithm: "SHA-256"\|"SHA-384"\|"SHA-512", data: base64 }` → `{ signature: base64 }` |

- `/sign` imza baytlarını döner: ECDSA'da DER (`SEQUENCE{INTEGER,INTEGER}`) veya
  ham r‖s olabilir; istemci (`js-udf-tools/signature` `signUdf`) ikisini de kabul
  eder. RSA imza PKCS#1 v1.5'tir.
- Hata yanıtları `{ error }`: 400 (eksik/geçersiz alan, desteklenmeyen özet,
  bilinmeyen sertifika), 403 (origin reddi), 404, 413 (>1 MB gövde), 500.
- `/certificates` ve `/sign` için `Origin` başlığı yoksa istek serbesttir
  (CLI/aynı makinedeki süreçler).

## 3. Origin izni ve PIN penceresi

- **Origin izni:** Tarayıcı isteğinde `Origin` başlığı varsa ve kalıcı izin
  listesinde değilse Electron onay penceresi açılır. Onaylanan origin config'e
  eklenir ve bir daha sorulmaz; reddedilirse `403 { error: "origin-denied" }`.
  Aynı origin için eş zamanlı istekler tek onay penceresini paylaşır.
  İzinler Ayarlar penceresinden tek tek kaldırılabilir.
- **PIN penceresi:** Her `POST /sign` isteğinde köprü kendi penceresinde PIN
  sorar (isteyen origin ve sertifika konusu gösterilir). Pencere hiçbir web
  içeriği yüklemez; `contextIsolation: true`, `nodeIntegration: false`,
  `sandbox: false` (yalnız yerel `preload.cjs`). PIN kütüphanede saklanmaz;
  oturum kapatılınca `C_Logout`/`C_CloseSession` yapılır. Pencere
  `ready-to-show` ateşlenmese bile `did-finish-load` sonrası gösterilir; onay/PIN
  penceresi 120 sn içinde yanıtlanmazsa kapanır, renderer çökmesi/başarısız
  yüklemede istek reddedilir (`pinChain`/`consentChain` kilitlenmez).
- **Protokol:** `saru-eimza://` (`app.setAsDefaultProtocolClient`, tek örnek
  kilidi). `saru-eimza://health` çağrısı uygulamayı başlatır veya zaten açıksa
  tepsi bildirimi gösterir. MSIX manifestine electron-builder `protocols`
  yapılandırmasıyla yazılır.

## 4. Sağlayıcılar

Electron uygulaması `js-udf-tools/signature-node` kullanır:

- **PKCS#11 (`pkcs11Module` dolu):** `listPkcs11Certificates` +
  `createPkcs11Signer` (PIN penceresinden gelen PIN callback ile; `pkcs11js`
  production bağımlılığıdır ve paketle birlikte gelir). Modül yolu Ayarlar
  penceresinde girilir
  (ör. AKİS sürücüsü, OpenSC `opensc-pkcs11.dll/so`); `pkcs11Label` ile
  sertifikalar filtrelenebilir.
- **Dosya sağlayıcısı (geliştirme):** `pkcs11Module` boşken
  `SARU_BRIDGE_CERT` + `SARU_BRIDGE_KEY` (DER sertifika + PKCS#8 anahtar) veya
  `bin/saru-eimza-bridge.mjs --cert --key` (Electron'suz CLI sunucusu).
- **Yapılandırılmadı:** `/certificates` boş liste döner, `/sign` açık hata verir.

## 5. Ayarlar, autostart ve yapılandırma

- Config: `app.getPath('userData')/config.json` — `pkcs11Module`, `pkcs11Label`,
  `cardType` (varsayılan `akis`; bilinmeyen değer `akis`'e düşer), `autostart`
  (varsayılan `true`), `allowedOrigins`. Bozuk dosyada varsayılanlar kullanılır;
  origin'ler normalize edilip tekilleştirilir.
- **İlk açılış / yapılandırılmamış kurulum:** `pkcs11Module` boş ve dosya
  sağlayıcısı env'i yoksa uygulama açılışta **Ayarlar penceresini otomatik
  açar**; kullanıcı boş tepsiye düşürülmez. Ayarlar'da durum bandı yapılandırma
  gerektiğini söyler.
- **Kart tipi + otomatik tarama (`src/core/drivers.mjs`, sıfır bağımlılık):**
  `CARD_TYPES` (AKİS, TürkTrust, E-Tuğra, SafeNet, OpenSC) bilinen PKCS#11
  yollarını ve resmî `downloadUrl`'i taşır. `candidatePaths` Windows `%Var%`
  ortam değişkenlerini büyük/küçük harf duyarsız genişletir (eksikte
  `SystemRoot`/`ProgramFiles` makul varsayılanları). `detectPkcs11Module`
  yollarda ilk var olanı (`found`), tüm eşleşmeleri ve seçilen tipin indirme
  bağlantısını döner.
- **Sürücü DLL'leri bundle'a konmaz** (lisans + mimari + bağımlılık). Ayarlar
  penceresinde kart tipi seçilir, **Otomatik tara** (`settings:detect` IPC)
  modül yolunu doldurur; bulunamazsa **Sürücüyü indir** (`shell:open-external`,
  yalnız `https://`) kart tipinin resmî kurulum sayfasını tarayıcıda açar.
  Yol alanı elle de girilebilir.
- Autostart: Store MSIX `windows.startupTask` (Windows Başlangıç uygulamaları
  ayarından yönetilir); NSIS Windows/macOS `app.setLoginItemSettings`, Linux
  `~/.config/autostart/saru-eimza-bridge.desktop`.
- Tepsi: durum (sağlayıcı adı), "Ayarlar…", "Köprüyü test et" (`/health`),
  "Çıkış". Pencere kapatmak uygulamayı kapatmaz. `pkcs11js` production
  bağımlılığıdır; electron-builder native modülü Electron ABI'sine göre
  yeniden derler (v0.2.1).

## 6. Dağıtım

- **GitHub Releases (birincil):** `v*` tag'i push edilince
  `.github/workflows/release.yml` matrix'i (Windows NSIS, macOS x64 DMG, Linux
  x64 AppImage+deb) derler ve aynı release'e ekler. Asset adları sürüm içermez
  (`saru-eimza-bridge-windows-x64.exe`, `-macos-x64.dmg`, `-linux-x64.AppImage`,
  `-linux-x64.deb`) — istemciler `releases/latest/download/<ad>` sabit URL'sini
  kullanır. Paketler imzasızdır (Windows SmartScreen uyarısı, macOS sağ tık → Aç).
- **Microsoft Store (MSIX):** MSIX hedefi (`npm run dist:store`,
  electron-builder 27 alpha + `winCodeSign` toolset) `.msixupload` üretir;
  `build.msix` içindeki `identityName`/`publisher`/`publisherDisplayName`/
  `displayName`/`applicationId` tanımlıdır; mağaza kimliği Partner Center ile
  eşleşir. Mağaza ve Windows simgeleri onaylanan SARU E-İmza logosunu kullanır.
  Paket Microsoft tarafından imzalanır; güncellemeler Store'dan gelir.
- **Güvenlik notu:** Full-trust MSIX'te harici PKCS#11 DLL yüklemesi gerçek
  Windows donanımında doğrulanmalıdır.

## 7. Testler

`node --test` (sıfır bağımlılık) — `test/store-packaging.test.mjs` (3): Store
kimliği, protokol, autostart bildirimi, paket türüne göre Windows kayıt davranışı
ve simge dosyaları; `test/bridge.test.mjs` (5): `/health`,
`/certificates`, `/sign` + imza doğrulama, hata yolları, origin onayı/reddi/
kaldırma; `test/config.test.mjs` (3): `normalizeOrigin`, origin policy, config
kaydet/yükle/temizleme + `cardType` normalizasyonu; `test/drivers.test.mjs` (5):
kart tipleri/bağlantılar, `%Var%` genişletme (büyük/küçük harf duyarsız,
fallback), platform yolları, `detectPkcs11Module` ilk eşleşme/`null`/hata
dayanıklılığı. Electron pencereleri (tray, onay, PIN, ayarlar) ve gerçek
kart/PKCS#11 entegrasyonu manuel doğrulanır.

## 8. Riskler / bilinen sınırlar

- Gerçek AKİS/PKCS#11 kart ve MSIX tam güven testi saha testi gerektirir.
- `pkcs11js` production bağımlılığı olarak paketlenir (v0.2.1); native rebuild
  electron-builder tarafından Electron ABI'sine göre CI'da yapılır. Sürüm
  `2.1.7`'ye sabitlenmiştir ve `postinstall` (`scripts/patch-pkcs11js.mjs`)
  argümansız `C_Initialize()` çağrısında `nullptr` geçirir (AKİS `akisp11.dll`
  NULL dışı argümanı `CKR_ARGUMENTS_BAD` ile reddeder; upstream #114).
- Sürücü DLL'leri bundle'lanmaz; tespit bilinen yollarla sınırlıdır. Kart
  tipinin kendi kurulum paketi resmî kanaldan kurulmalıdır (kısayol: Ayarlar →
  Sürücüyü indir).
- **CAPI/CNG (Windows sertifika mağazası / minidriver) yolu kapsam dışıdır**
  (UYAP Doküman Editörü bu yolu kullanır: CAPI/CNG mağazası, DLL yolu aramaz).
  Gelecek planı: `docs/plan/E-Imza-CAPI-CNG-ve-Windows-Store-Plani.md`.
- İmzalama olayları denetlenmez (log/audit yok); yalnız loopback ve origin
  izniyle korunur.
- Electron pencereleri otomatik GUI testi dışındadır.
