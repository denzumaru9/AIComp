import { describe, expect, it } from 'vitest';
import { assertAuthSecret } from './config.js';

describe('Creator authentication configuration', () => {
  it('requires a stable signing secret of at least 32 characters', () => {
    expect(() => assertAuthSecret({})).toThrow('AICOMP_AUTH_SECRET');
    expect(() => assertAuthSecret({ AICOMP_AUTH_SECRET: 'short' })).toThrow('AICOMP_AUTH_SECRET');
  });

  it('accepts a valid auth secret in development and production', () => {
    expect(() => assertAuthSecret({
      NODE_ENV: 'production',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
    expect(() => assertAuthSecret({
      NODE_ENV: 'development',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
  });
});
