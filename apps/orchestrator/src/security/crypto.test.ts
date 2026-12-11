import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, signAccessToken, verifyAccessToken, hashOpaqueToken, encryptTotpSecret, decryptTotpSecret, verifyTotpCode } from './crypto.js';

describe('creator credential cryptography', () => {
  it('stores a salted scrypt hash instead of the original password', async () => {
    const password = 'a-long-unique-creator-password';
    const encoded = await hashPassword(password);
    expect(encoded).not.toContain(password);
    expect(encoded.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword(password, encoded)).toBe(true);
    expect(await verifyPassword('a-different-password', encoded)).toBe(false);
  });

  it('signs access tokens and rejects tampering or expiry', () => {
    const secret = 'test-auth-secret-with-at-least-32-characters';
    const claims = { sub: 'creator-1', sid: 'session-1', iat: 100, exp: 200 };
    const token = signAccessToken(claims, secret);
    expect(verifyAccessToken(token, secret, 150)).toEqual(claims);
    expect(verifyAccessToken(token, secret, 201)).toBeNull();
    const [header, payload, signature] = token.split('.');
    const tamperedSignature = `${signature?.[0] === 'a' ? 'b' : 'a'}${signature?.slice(1) ?? ''}`;
    expect(verifyAccessToken(`${header}.${payload}.${tamperedSignature}`, secret, 150)).toBeNull();
  });

  it('hashes refresh tokens deterministically without retaining their plaintext', () => {
    const token = 'random-refresh-token-value';
    expect(hashOpaqueToken(token)).toBe(hashOpaqueToken(token));
    expect(hashOpaqueToken(token)).not.toBe(token);
  });

  it('encrypts TOTP secrets and validates one-time authenticator steps', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const key = 'test-auth-secret-with-at-least-32-characters';
    const encrypted = encryptTotpSecret(secret, key);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted, key)).toBe(secret);
    expect(verifyTotpCode(secret, '287082', 59_000)).toBe(1);
    expect(verifyTotpCode(secret, '287082', 59_000, 1)).toBeNull();
    expect(verifyTotpCode(secret, '000000', 59_000)).toBeNull();
  });

});
