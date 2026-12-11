import { describe, expect, it } from 'vitest';
import { assertWebSocketAccessToken } from './config.js';

describe('Creator authentication configuration', () => {
  it('requires a stable signing secret of at least 32 characters', () => {
    expect(() => assertWebSocketAccessToken({})).toThrow('AICOMP_AUTH_SECRET');
    expect(() => assertWebSocketAccessToken({ AICOMP_AUTH_SECRET: 'short' })).toThrow('AICOMP_AUTH_SECRET');
  });

  it('accepts a valid auth secret in development and production', () => {
    expect(() => assertWebSocketAccessToken({
      NODE_ENV: 'production',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
    expect(() => assertWebSocketAccessToken({
      NODE_ENV: 'development',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
  });
});
