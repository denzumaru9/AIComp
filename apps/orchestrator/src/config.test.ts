import { describe, expect, it } from 'vitest';
import { assertWebSocketAccessToken } from './config.js';

describe('WebSocket access token configuration', () => {
  it('requires an access token in production', () => {
    expect(() => assertWebSocketAccessToken({ NODE_ENV: 'production' }))
      .toThrow('AICOMP_ACCESS_TOKEN is required when NODE_ENV=production');
  });

  it('accepts a configured production token', () => {
    expect(() => assertWebSocketAccessToken({
      NODE_ENV: 'production',
      AICOMP_ACCESS_TOKEN: 'test-token-with-sufficient-length',
    })).not.toThrow();
  });

  it('allows an unset token in local development', () => {
    expect(() => assertWebSocketAccessToken({ NODE_ENV: 'development' })).not.toThrow();
  });
});
