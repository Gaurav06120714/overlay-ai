import { encryptToken, decryptToken } from './crypto';

/**
 * Encryption at rest for chat messages. Stored form is a self-describing string
 * (`enc1.<iv-b64>.<cipher-b64>`) so we can tell encrypted rows from legacy plaintext.
 *
 * This is encryption AT REST (DB), NOT end-to-end — the server still decrypts to
 * sanitize + moderate + broadcast. It protects the database dump, not the server.
 */

const PREFIX = 'enc1.';

/** Encrypt a message for storage. */
export function encryptMessage(plain: string): string {
  const { cipher, iv } = encryptToken(plain);
  return `${PREFIX}${iv.toString('base64')}.${cipher.toString('base64')}`;
}

/** Decrypt a stored message. Legacy plaintext (no prefix) or any failure returns the
 *  input unchanged, so existing messages and a key mishap never break the chat. */
export function decryptMessage(stored: string): string {
  if (!stored || !stored.startsWith(PREFIX)) return stored;
  try {
    const [, ivB64, cipherB64] = stored.split('.');
    return decryptToken(Buffer.from(cipherB64, 'base64'), Buffer.from(ivB64, 'base64'));
  } catch {
    return stored;
  }
}
