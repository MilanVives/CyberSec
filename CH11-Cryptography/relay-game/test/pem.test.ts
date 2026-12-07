import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { fingerprint, isPublicKeyPem, normalizePem, replacePublicKeys, shortFp } from '../src/pem';

const pem = readFileSync(new URL('./fixtures/pub.pem', import.meta.url), 'utf8');
const pem2 = readFileSync(new URL('./fixtures/pub2.pem', import.meta.url), 'utf8');
const expected = readFileSync(new URL('./fixtures/pub.sha256', import.meta.url), 'utf8').trim();

test('fingerprint equals openssl dgst -sha256 of the file', async () => {
  expect(await fingerprint(pem)).toBe(expected);
});

test('CRLF and missing trailing newline give the same fingerprint', async () => {
  const windows = pem.trimEnd().replace(/\n/g, '\r\n');
  expect(await fingerprint(windows)).toBe(expected);
});

test('surrounding whitespace is ignored', async () => {
  expect(await fingerprint('\n  ' + pem + '  ')).toBe(expected);
  expect(normalizePem('  ' + pem)).toBe(pem);
});

test('shortFp groups the first 16 hex chars in 4s', () => {
  expect(shortFp('3aa6d254fea546ac20972bc68713ae9a')).toBe('3aa6 d254 fea5 46ac');
});

test('replacePublicKeys swaps every block and counts them', () => {
  const text = `Here is my key:\n${pem}\nand again\n${pem}`;
  const r = replacePublicKeys(text, pem2);
  expect(r.count).toBe(2);
  expect(r.text).not.toContain(pem.trim());
  expect(r.text.split(pem2.trim()).length).toBe(3);
  expect(r.text.startsWith('Here is my key:')).toBe(true);
});

test('replacePublicKeys leaves text without keys unchanged', () => {
  expect(replacePublicKeys('just a hash 1234', pem2)).toEqual({ text: 'just a hash 1234', count: 0 });
});

test('isPublicKeyPem accepts a public key and rejects a private key', () => {
  expect(isPublicKeyPem(pem)).toBe(true);
  expect(isPublicKeyPem('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n')).toBe(false);
  expect(isPublicKeyPem('hello')).toBe(false);
});
