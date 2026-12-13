import { describe, expect, it } from 'vitest';
import {
  extractBearerToken,
  signAuthToken,
  verifyAuthToken,
} from '../src/middleware/auth.js';

describe('Auth JWT helpers', () => {
  const testSecret = 'test-secret-key-with-sufficient-length';

  it('signs and verifies a JWT payload', () => {
    const token = signAuthToken(
      { userId: 'user-123', email: 'test@roadalert.in', name: 'Rohan' },
      testSecret,
      '1h'
    );
    const decoded = verifyAuthToken(token, testSecret);
    expect(decoded).toEqual({
      userId: 'user-123',
      email: 'test@roadalert.in',
      name: 'Rohan',
    });
  });

  it('extracts bearer token cleanly', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken('Basic xyz')).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });
});
