/**
 * Mirrors adapter.in.web.exception.ApiError — the one error shape every
 * sso-backend error response shares (400/401/403/404/405/422/5xx).
 */
export interface ApiFieldViolation {
  field: string;
  message: string;
}

export interface ApiError {
  timestamp: string;
  status: number;
  error: string;
  message: string;
  path: string;
  violations: ApiFieldViolation[];
}

/** A request that never reached the backend at all (offline, DNS, timeout,
 * CORS rejection) — has no ApiError body to read, so it's modeled distinctly
 * from a real 4xx/5xx response. */
export interface NetworkFailure {
  kind: 'network';
  message: string;
}

export type MappedApiError = { kind: 'api'; error: ApiError } | NetworkFailure;

function isApiErrorShape(value: unknown): value is ApiError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['status'] === 'number' &&
    typeof candidate['message'] === 'string' &&
    Array.isArray(candidate['violations'])
  );
}

/**
 * Normalizes an HttpErrorResponse into either a real backend ApiError or a
 * generic network failure — the one place in the app that reasons about
 * "what actually went wrong" so components never inspect raw HTTP errors.
 */
export function mapHttpError(err: unknown): MappedApiError {
  const httpError = err as { status?: number; error?: unknown } | null;

  if (httpError && typeof httpError.status === 'number' && httpError.status > 0 && isApiErrorShape(httpError.error)) {
    return { kind: 'api', error: httpError.error };
  }

  return {
    kind: 'network',
    message: "We couldn't reach the server. Check your connection and try again.",
  };
}

/** Looks up a field-level violation message, if the backend sent one. */
export function violationFor(error: ApiError, field: string): string | null {
  return error.violations.find((v) => v.field === field)?.message ?? null;
}
