/**
 * Decode-only helper for reading an access token's claims for UI display
 * and navigation convenience. This performs NO signature verification — the
 * backend (JwtAccessTokenValidator) is the sole authority on whether a
 * token is genuine. Never use anything decoded here as an authorization
 * decision; it exists purely so the session page can show who's logged in
 * without a GET /api/v1/me endpoint (which sso-backend does not have).
 *
 * Claim shape mirrors exactly what JwtAccessTokenIssuer sets: sub, iss,
 * iat, exp, client_id, roles. There is no `aud` claim — do not invent one.
 */
export interface AegisJwtClaims {
  sub: string;
  iss: string;
  iat: number;
  exp: number;
  client_id: string;
  roles: string[];
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function isAegisJwtClaims(value: unknown): value is AegisJwtClaims {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['sub'] === 'string' &&
    typeof candidate['exp'] === 'number' &&
    typeof candidate['iat'] === 'number' &&
    typeof candidate['client_id'] === 'string' &&
    Array.isArray(candidate['roles'])
  );
}

/** Returns the decoded claims, or null if the token is malformed/unreadable
 * — never throws, since this is display-only and a bad token here just
 * means "show nothing," not an application error. */
export function decodeJwtClaims(accessToken: string): AegisJwtClaims | null {
  const parts = accessToken.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const payload: unknown = JSON.parse(base64UrlDecode(parts[1]));
    return isAegisJwtClaims(payload) ? payload : null;
  } catch {
    return null;
  }
}

/** Whether the claims' exp has passed, for UX only (e.g. proactively
 * refreshing) — the backend still re-validates on every request regardless. */
export function isClaimsExpired(claims: AegisJwtClaims, nowSeconds = Date.now() / 1000): boolean {
  return claims.exp <= nowSeconds;
}
