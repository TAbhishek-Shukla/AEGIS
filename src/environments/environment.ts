import { AegisEnvironment } from '../app/core/config/app-config';

/**
 * Production configuration. Real values must be supplied by the deployment
 * pipeline (build-time replacement of this file, or a post-build config
 * injection step) — never hardcode a real clientSecret here or commit one.
 * See docs/README.md "Client credential limitation" for why this value can
 * never be confidential in a browser SPA regardless of how it's supplied.
 */
export const environment: AegisEnvironment = {
  production: true,
  apiBaseUrl: 'https://REPLACE_WITH_PRODUCTION_API_ORIGIN',
  clientId: 'REPLACE_WITH_PRODUCTION_CLIENT_ID',
  clientSecret: 'REPLACE_WITH_PRODUCTION_CLIENT_SECRET',
};
