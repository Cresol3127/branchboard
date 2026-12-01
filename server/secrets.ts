import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM sealing for provider keys at rest (hosted mode). The key lives only in the server
 * environment (BRANCHBOARD_ENCRYPTION_KEY, 32 bytes base64). The additional authenticated data
 * binds each ciphertext to its owner and provider, so a row copied to another user or provider
 * fails to decrypt. Format: `v1:<iv base64>:<ciphertext+tag base64>`.
 */
export type KeyCipher = {
  seal(plain: string, aad: string): string;
  open(sealed: string, aad: string): string;
};

export function keyCipher(base64Key: string | undefined): KeyCipher {
  const key = Buffer.from(base64Key ?? '', 'base64');
  if (key.length !== 32)
    throw new Error('BRANCHBOARD_ENCRYPTION_KEY must be 32 random bytes, base64-encoded.');
  return {
    seal(plain, aad) {
      if (!plain) return '';
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(aad, 'utf8'));
      const body = Buffer.concat([
        cipher.update(plain, 'utf8'),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
      return `v1:${iv.toString('base64')}:${body.toString('base64')}`;
    },
    open(sealed, aad) {
      if (!sealed) return '';
      const [version, ivText, bodyText] = sealed.split(':');
      if (version !== 'v1' || !ivText || !bodyText) throw new Error('Unreadable saved key.');
      const iv = Buffer.from(ivText, 'base64');
      const body = Buffer.from(bodyText, 'base64');
      if (iv.length !== 12 || body.length < 17) throw new Error('Unreadable saved key.');
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(body.subarray(body.length - 16));
      return Buffer.concat([
        decipher.update(body.subarray(0, body.length - 16)),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}
