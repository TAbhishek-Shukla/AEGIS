import { ApiError, mapHttpError, violationFor } from './api-error';

const sampleError: ApiError = {
  timestamp: new Date().toISOString(),
  status: 400,
  error: 'Bad Request',
  message: 'Validation failed',
  path: '/api/v1/registrations',
  violations: [{ field: 'email', message: 'must be a well-formed email address' }],
};

describe('mapHttpError', () => {
  it('recognizes a real backend ApiError body', () => {
    const result = mapHttpError({ status: 400, error: sampleError });
    expect(result).toEqual({ kind: 'api', error: sampleError });
  });

  it('falls back to a network failure when there is no response at all', () => {
    const result = mapHttpError({ status: 0, error: null });
    expect(result.kind).toBe('network');
  });

  it('falls back to a network failure for a non-HTTP thrown value', () => {
    const result = mapHttpError(new Error('boom'));
    expect(result.kind).toBe('network');
  });
});

describe('violationFor', () => {
  it('finds a matching field violation', () => {
    expect(violationFor(sampleError, 'email')).toBe('must be a well-formed email address');
  });

  it('returns null when no violation matches the field', () => {
    expect(violationFor(sampleError, 'password')).toBeNull();
  });
});
