import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
function deriveKey(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, SCRYPT_OPTIONS, (error, derived) => {
      if (error) reject(error);
      else resolve(derived as Buffer);
    });
  });
}
const PASSWORD_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function safeEqual(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await deriveKey(password, salt, PASSWORD_KEY_LENGTH);
  return `scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, n, r, p, saltText, hashText] = encoded.split('$');
  if (algorithm !== 'scrypt' || !n || !r || !p || !saltText || !hashText) return false;
  const N = Number(n);
  const costR = Number(r);
  const costP = Number(p);
  if (N !== SCRYPT_OPTIONS.N || costR !== SCRYPT_OPTIONS.r || costP !== SCRYPT_OPTIONS.p) return false;
  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(hashText, 'base64url');
    const actual = await deriveKey(password, salt, expected.length);
    return safeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function randomOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  iat: number;
  exp: number;
}

export function signAccessToken(claims: AccessTokenClaims, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const unsigned = `${header}.${payload}`;
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

export function verifyAccessToken(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): AccessTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) return null;
  const unsigned = `${headerPart}.${payloadPart}`;
  const expected = createHmac('sha256', secret).update(unsigned).digest();
  const supplied = Buffer.from(signaturePart, 'base64url');
  if (!safeEqual(expected, supplied)) return null;
  try {
    const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
    const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as AccessTokenClaims;
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;
    if (typeof claims.sub !== 'string' || typeof claims.sid !== 'string') return null;
    if (!Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || claims.exp <= nowSeconds) return null;
    if (claims.iat > nowSeconds + 60) return null;
    return claims;
  } catch {
    return null;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(input: string): Buffer {
  const normalized = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error('Invalid TOTP secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (output.length < 10) throw new Error('Invalid TOTP secret');
  return Buffer.from(output);
}

function deriveMfaEncryptionKey(keyMaterial: string): Buffer {
  return createHash('sha256').update('AIComp MFA encryption v1\\0').update(keyMaterial).digest();
}

export function encryptTotpSecret(secret: string, keyMaterial: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveMfaEncryptionKey(keyMaterial), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptTotpSecret(encrypted: string, keyMaterial: string): string {
  const [version, ivText, tagText, ciphertextText] = encrypted.split('.');
  if (version !== 'v1' || !ivText || !tagText || !ciphertextText) throw new Error('Encrypted TOTP secret is invalid');
  const decipher = createDecipheriv('aes-256-gcm', deriveMfaEncryptionKey(keyMaterial), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function verifyTotpCode(secret: string, code: string, nowMs = Date.now(), lastAcceptedStep = -1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  let key: Buffer;
  try { key = decodeBase32(secret); } catch { return null; }
  const currentStep = Math.floor(nowMs / 30_000);
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step <= lastAcceptedStep || step < 0) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac('sha1', key).update(counter).digest();
    const offset = digest[digest.length - 1]! & 0x0f;
    const binary = ((digest[offset]! & 0x7f) << 24)
      | ((digest[offset + 1]! & 0xff) << 16)
      | ((digest[offset + 2]! & 0xff) << 8)
      | (digest[offset + 3]! & 0xff);
    const expected = String(binary % 1_000_000).padStart(6, '0');
    if (safeEqual(Buffer.from(expected), Buffer.from(code))) return step;
  }
  return null;
}

export function generateRecoveryCode(): string {
  return randomBytes(8).toString('hex').toUpperCase();
}

export function constantTimeEqualString(leftValue: string, rightValue: string): boolean {
  return safeEqual(Buffer.from(leftValue), Buffer.from(rightValue));
}
