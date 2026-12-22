import { createECDH, createHmac, createPrivateKey, sign } from 'node:crypto';

/**
 * A stable EC P-256 key for this installation, so a paired phone can tell its
 * own server from another machine answering at the same address.
 *
 * Derived from JWT_SECRET (no migration, no extra file). Changing that secret
 * changes the identity, and phones then ask to be paired again.
 */
export function serverIdentity(secret: string, nonce: string) {
  const d = createHmac('sha256', secret)
    .update('orderrestro:server-identity:v1')
    .digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(d);
  const point = ecdh.getPublicKey(); // 0x04 || x || y
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: d.toString('base64url'),
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
  });
  const data = Buffer.from(`orderrestro-identity:${nonce}`);
  return {
    // SubjectPublicKeyInfo, base64: what both Android and WebCrypto import.
    publicKey: Buffer.concat([
      Buffer.from(
        '3059301306072a8648ce3d020106082a8648ce3d030107034200',
        'hex',
      ),
      point,
    ]).toString('base64'),
    signature: sign('sha256', data, key).toString('base64'), // DER (Android)
    signatureRaw: sign('sha256', data, {
      key,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64'), // WebCrypto
  };
}
