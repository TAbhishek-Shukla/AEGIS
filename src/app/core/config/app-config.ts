import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Shape of src/environments/environment*.ts. clientSecret exists only
 * because the current sso-backend login contract requires it in the request
 * body — it is not, and cannot be, confidential once shipped to a browser.
 * See docs/README.md "Client credential limitation".
 */
export interface AegisEnvironment {
  production: boolean;
  apiBaseUrl: string;
  clientId: string;
  clientSecret: string;
}

/** Injectable wrapper over `environment` so components/services depend on a
 * token rather than importing the environment file directly — keeps the
 * config source swappable (e.g. for tests) without touching consumers. */
export const APP_CONFIG = new InjectionToken<AegisEnvironment>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => environment,
});
