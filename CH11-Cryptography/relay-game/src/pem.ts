// PEM helpers. The fingerprint must equal `openssl dgst -sha256 pub.pem` on the file
// `openssl rsa -pubout` wrote: LF line endings and exactly one trailing newline.

const PUBLIC_BLOCK = /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/g;

export function normalizePem(pem: string): string {
  return pem.replace(/\r\n?/g, '\n').trim() + '\n';
}

export async function fingerprint(pem: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizePem(pem));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function shortFp(fp: string): string {
  return fp.slice(0, 16).match(/.{4}/g)!.join(' ');
}

export function isPublicKeyPem(s: string): boolean {
  const t = normalizePem(s).trim();
  return /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+-----END PUBLIC KEY-----$/.test(t);
}

export function replacePublicKeys(text: string, replacement: string): { text: string; count: number } {
  let count = 0;
  const key = normalizePem(replacement).trim();
  const out = text.replace(PUBLIC_BLOCK, () => { count++; return key; });
  return { text: out, count };
}
