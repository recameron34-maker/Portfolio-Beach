/**
 * SHA-256 as lowercase hex, through the platform's SubtleCrypto: the one hash of the web app. The
 * static preview hashes with it (lock hashes, intake content hashes, workbook template
 * signatures, src/preview/hash.ts), and the Team holdings page works a workbook's signature out
 * with it, so a template written from the page matches the one the intakes compute. Browsers
 * offer SubtleCrypto only in secure contexts (https or localhost): where there is none, a caller
 * says so rather than inventing a hash.
 */
export function subtleCrypto(): SubtleCrypto | undefined {
  return (globalThis.crypto as Crypto | undefined)?.subtle;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = subtleCrypto();
  if (subtle === undefined) throw new Error('SHA-256 is not available in this context');
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The hash of text as the Team holdings readers take it, or null where the platform has none. */
export function platformSha256Hex(): ((text: string) => Promise<string>) | null {
  return subtleCrypto() === undefined ? null : (text) => sha256Hex(text);
}
