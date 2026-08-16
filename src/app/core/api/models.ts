/**
 * TypeScript mirrors of sso-backend's actual DTOs
 * (adapter.in.web.dto.*), field-for-field — including the literal
 * snake_case keys on TokenResponse. Do not rename these; the backend is
 * frozen and these shapes are copied directly from its source, not
 * paraphrased or camelCased.
 */

export interface LoginRequest {
  clientId: string;
  clientSecret: string;
  email: string;
  password: string;
}

/**
 * Shared success shape for both POST /api/v1/login and
 * POST /api/v1/token/refresh (backend's TokenResponse.java).
 */
export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface LogoutRequest {
  refreshToken: string;
}

export interface RegisterUserRequest {
  email: string;
  password: string;
  name: string;
}

/**
 * Deliberately identical whether the email was new or already registered
 * (backend enumeration-resistance rule) — never branch UI copy on this.
 */
export interface RegisterUserResponse {
  message: string;
}

export interface PingResponse {
  status: string;
  timestamp: string;
}
