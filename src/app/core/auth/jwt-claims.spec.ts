import { decodeJwtClaims, isClaimsExpired } from './jwt-claims';

function encodeSegment(obj: unknown): string {
  return btoa(JSON.stringify(obj))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('decodeJwtClaims', () => {
  it('decodes a well-formed token matching the backend claim shape', () => {
    const payload = {
      sub: 'user-1',
      iss: 'sso-backend',
      iat: 1000,
      exp: 2000,
      client_id: 'aegis-web',
      roles: ['ADMIN', 'USER'],
    };
    const token = `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment(payload)}.signature`;

    expect(decodeJwtClaims(token)).toEqual(payload);
  });

  it('returns null for a token with the wrong number of segments', () => {
    expect(decodeJwtClaims('not-a-jwt')).toBeNull();
  });

  it('returns null when the payload is missing required claims', () => {
    const token = `${encodeSegment({})}.${encodeSegment({ sub: 'user-1' })}.sig`;
    expect(decodeJwtClaims(token)).toBeNull();
  });

  it('returns null for unparseable base64/JSON instead of throwing', () => {
    expect(decodeJwtClaims('a.!!!not-base64!!!.c')).toBeNull();
  });
});

describe('isClaimsExpired', () => {
  const claims = { sub: 'u', iss: 'sso-backend', iat: 0, exp: 1000, client_id: 'c', roles: [] };

  it('is false before expiry', () => {
    expect(isClaimsExpired(claims, 999)).toBe(false);
  });

  it('is true at or after expiry', () => {
    expect(isClaimsExpired(claims, 1000)).toBe(true);
    expect(isClaimsExpired(claims, 1001)).toBe(true);
  });
});
