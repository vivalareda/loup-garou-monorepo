import { describe, expect, it } from 'vitest';
import { resolveBackendUrl } from '@/utils/backend-url';

describe('resolveBackendUrl', () => {
  it('uses the configured server', () => {
    expect(resolveBackendUrl('https://game.test', '192.168.1.10:8081')).toBe(
      'https://game.test'
    );
  });

  it('falls back to the machine that serves the app', () => {
    expect(resolveBackendUrl(undefined, '192.168.1.10:8081')).toBe(
      'http://192.168.1.10:3000'
    );
    expect(resolveBackendUrl('', 'localhost:8081')).toBe(
      'http://localhost:3000'
    );
  });

  it('asks for a server when there is nothing to fall back on', () => {
    expect(() => resolveBackendUrl(undefined, undefined)).toThrow(
      'EXPO_PUBLIC_BACKEND_SERVER_URL'
    );
    expect(() => resolveBackendUrl(undefined, 'abc-8081.exp.direct')).toThrow(
      'EXPO_PUBLIC_BACKEND_SERVER_URL'
    );
  });
});
