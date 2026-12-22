import { createPrivateKey, sign as cryptoSign, X509Certificate } from 'node:crypto';

const HASH_NAMES = {
  'SHA-256': 'sha256',
  'SHA-384': 'sha384',
  'SHA-512': 'sha512',
};

/**
 * Geliştirme/test için dosya anahtarı sağlayıcısı (DER sertifika + PKCS#8
 * anahtar). Gerçek akıllı kart için Electron uygulaması
 * `js-udf-tools/signature-node` PKCS#11 sağlayıcısını kullanır.
 */
export function createFileProvider({ certificate, privateKey }) {
  const certBytes = new Uint8Array(certificate);
  const x509 = new X509Certificate(Buffer.from(certBytes));
  const key = createPrivateKey({
    key: Buffer.from(privateKey),
    format: 'der',
    type: 'pkcs8',
  });
  const entry = {
    id: 'file-1',
    subject: x509.subject,
    serialNumber: x509.serialNumber,
    certificate: certBytes,
  };
  return {
    name: 'file',
    async listCertificates() {
      return [entry];
    },
    async sign({ certificateId, hashAlgorithm, data }) {
      if (certificateId && certificateId !== entry.id) {
        throw new Error(`Sertifika bulunamadı: ${certificateId}`);
      }
      const hashName = HASH_NAMES[hashAlgorithm];
      if (!hashName) throw new Error(`Desteklenmeyen özet algoritması: ${hashAlgorithm}`);
      return new Uint8Array(cryptoSign(hashName, data, key));
    },
  };
}
