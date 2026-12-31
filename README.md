# Saru E-İmza Köprüsü

UDF Editör'ün (ve diğer web uygulamalarının) **tarayıcıdan akıllı kart / USB
token** ile nitelikli elektronik imza atması için yerel yardımcı uygulama.
AKİS benzeri köprü modeli: uygulama bilgisayarda tepside çalışır, `127.0.0.1`
üzerinde küçük bir HTTP köprüsü açar; **PIN ve özel anahtar tarayıcıya hiç
gitmez**, imza zarfını (`sign.sgn`) `js-udf-tools` tarayıcıda üretir.

- Protokol ve güvenlik SPEC'i: [`docs/SPEC.md`](docs/SPEC.md)
- Kütüphane: [`js-udf-tools`](https://www.npmjs.com/package/js-udf-tools) (`js-udf-tools/signature` + `js-udf-tools/signature-node`)

## Nasıl çalışır?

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

### Köprü protokolü (`127.0.0.1:18725`)

| İstek | Yanıt |
|---|---|
| `GET /health` | `{ ok: true, name: "saru-eimza-bridge", version, provider }` |
| `GET /certificates` | `{ certificates: [{ id, subject?, serialNumber?, certificate: base64(DER) }] }` |
| `POST /sign` `{ certificateId, hashAlgorithm: "SHA-256"\|"SHA-384"\|"SHA-512", data: base64 }` | `{ signature: base64 }` — ECDSA'da DER veya ham r‖s; `signUdf` ikisini de kabul eder |

Tarayıcı isteklerinde `Origin` başlığı listede değilse onay penceresi açılır;
reddedilirse `403 { error: "origin-denied" }`. Origin başlığı olmayan istekler
(CLI/aynı makine) serbesttir.

## Kurulum

### GitHub Releases (Windows / macOS / Linux)

[Releases](../../releases/latest) sayfasından işletim sisteminize uygun paketi
indirin (sabit asset adları; `releases/latest/download/<ad>` doğrudan çalışır):

- Windows (x64): `saru-eimza-bridge-windows-x64.exe`
- macOS (x64; Apple Silicon'da Rosetta gerekir): `saru-eimza-bridge-macos-x64.dmg`
- Linux (x64): `saru-eimza-bridge-linux-x64.AppImage` / `saru-eimza-bridge-linux-x64.deb`

Paketler imzasızdır: Windows'ta SmartScreen uyarısı çıkabilir, macOS'ta ilk
açılışta sağ tık → **Aç** gerekir. Yeni sürümler `v*` tag'i ile GitHub Actions'ın
ürettiği release'e eklenir. Microsoft Store (MSIX) dağıtımı ileride eklenecektir.

Kurulumdan sonra uygulama tepside açılır ve **oturum açılışında otomatik
başlar** (Ayarlar'dan kapatılabilir). **Kart sürücüsü ayarlanmamışsa Ayarlar
penceresi otomatik açılır**; boş tepsiye düşüp yapılandırmayı gizlemez.

Ayarlar'da **Kart tipi**'ni seçip **Otomatik tara**'ya basın (e-Devlet'teki
kart tipi seçimi gibi):

| Kart tipi | Aranan PKCS#11 modülü (özet) |
|---|---|
| AKİS (TÜBİTAK Kamu SM) | `C:\Windows\System32\akisp11.dll`, `%ProgramFiles%\AKIS\...` |
| TürkTrust | `bit4ipki.dll`, `aetpkss1.dll` |
| E-Tuğra (SafeSign) | `siecap11.dll`, `asepkcs.dll` |
| SafeNet / Thales eToken | `eTPKCS11.dll` |
| OpenSC (genel) | `opensc-pkcs11.dll` / `.so` |

Köprü sürücü DLL'lerini **bundle'lamaz** (lisans + mimari + bağımlılık); bilinen
yollarda arar, ilk bulduğu yolu `PKCS#11 modül yolu` alanına yazar. Bulamazsa
**Sürücüyü indir** düğmesi kart tipinin resmî kurulum sayfasını tarayıcıda açar;
sürücü kurulduktan sonra **Otomatik tara** tekrar denenir. macOS/Linux
karşılıkları da (`libakisp11.so`/`libakisp11.dylib`, OpenSC yolları) taranır.

## Kullanım

1. UDF Editör'ü açın, belgeyi düzenleyin.
2. **İmzala** → köprüye ilk erişimde "Site erişim izni" penceresi çıkar →
   **İzin ver**.
3. **İmza onayı** penceresinde PIN'inizi girin → belge imzalanır ve
   `<ad>-imzali.udf` olarak iner.

Köprü kapalıysa editördeki diyalog "E-imza yardımcısını başlat" düğmesini
gösterir; düğme `saru-eimza://health` özel protokolünü çağırarak uygulamayı
açtırır (tarayıcı ilk seferde onay ister). Uygulama kurulu değilse mağaza /
indirme bağlantısı gösterilir.

İmza onayı / site izni penceresi 120 saniye içinde yanıtlanmazsa kapanır ve
istek reddedilir; pencere yüklenemez veya renderer çökerse akış askıda kalmaz
(sonraki imza istekleri çalışmaya devam eder).

## Geliştirme

Köprü çekirdeği (`src/core/`) ve testleri **sıfır bağımlılıkla** Node 20+ ile
çalışır:

```bash
npm install                 # Electron + js-udf-tools (uygulamayı çalıştırmak için)
npm start                   # Electron yardımcı (tray + pencereler)
npm test                    # node --test — çekirdek testleri (protokol, origin, config, sürücü tarama)
```

Electron'suz geliştirme sunucusu (dosya anahtarıyla, sentetik sertifika):

```bash
node bin/saru-eimza-bridge.mjs \
  --cert test/fixtures/signer.der --key test/fixtures/signer-key.p8 \
  --allow http://localhost:3100
```

Electron uygulamasında dosya anahtarıyla denemek için:
`SARU_BRIDGE_CERT=... SARU_BRIDGE_KEY=... npm start` (PKCS#11 modülü boşken).

### Paketleme

```bash
npm run dist:win      # NSIS (.exe)
npm run dist:mac      # DMG
npm run dist:linux    # AppImage + deb
npm run dist:store    # MSIX (.msixupload — Microsoft Store / Partner Center)
```

**GitHub Releases:** `v*` tag'i push edilince `.github/workflows/release.yml`
üç işletim sisteminde (Windows NSIS, macOS x64 DMG, Linux x64 AppImage+deb)
derleyip aynı release'e ekler.

**Microsoft Store (MSIX):** Partner Center kimliği `package.json` → `build.msix`
alanında tanımlıdır (Store ID: `9NVF4KZXXLV0`). `npm run dist:store`
electron-builder MSIX hedefiyle (beta; `electron-builder@27` alpha pinli)
`.msixupload` üretir; bu dosya Partner Center'a yüklenir. MSIX paketi Microsoft
tarafından imzalanır; SmartScreen sertifikası gerekmez. `protocols` (`saru-eimza`)
kaydı MSIX manifestinde yapılır. MSIX otomatik başlatma ayarı Windows StartupTask
üzerinden yönetilir; NSIS/macOS/Linux davranışı korunur. MSIX derlemesi Windows
gerektirir (Linux'ta desteklenmez). Gerçek kart, protokol aktivasyonu ve başlangıç
işlemi Store paketi kurulduktan sonra ayrıca doğrulanmalıdır.

## Güvenlik

- PIN ve özel anahtar uygulamadan çıkmaz; yalnız `127.0.0.1:18725` dinlenir.
- İzinli origin listesi ilk kullanımda onay penceresiyle oluşur; Ayarlar'dan
  tek tek kaldırılabilir.
- Kullanılan kütüphaneler: `electron`, `js-udf-tools` (MITNC-1.0) ve native kart
  erişimi için `pkcs11js` (production bağımlılığı, `2.1.7` sabit; paketle birlikte
  gelir ve electron-builder tarafından Electron ABI'sine göre derlenir).
  `postinstall` (`scripts/patch-pkcs11js.mjs`): pkcs11js'in argümansız
  `C_Initialize()` çağrısında `nullptr` geçmesini sağlar (AKİS `akisp11.dll`
  NULL dışı argümanı `CKR_ARGUMENTS_BAD` ile reddeder; upstream issue #114).

## Depo yapısı

```
bin/saru-eimza-bridge.mjs   geliştirme CLI sunucusu (dosya anahtarı)
src/core/                   köprü sunucusu, origin policy, config, dosya sağlayıcı, sürücü tarama (sıfır bağımlılık)
src/main.cjs                Electron ana süreç (tray, pencereler, autostart, protokol, PKCS#11 sağlayıcı)
src/preload.cjs             IPC köprüsü (contextIsolation)
src/renderer/               onay, PIN, ayarlar pencereleri (HTML/CSS/JS)
test/                       node --test çekirdek testleri + sentetik fixture
assets/                     uygulama ve tepsi ikonları
build/appx/                 MSIX logo varlıkları
build/icon-source.png       onaylanan ana logo (Pillow ile scripts/make-icons.py yeniden üretir)
```

## Lisans

[MIT + NO CLAUDE (MITNC-1.0)](https://github.com/the-shop/mitnc) — [`LICENSE`](./LICENSE)
