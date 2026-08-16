import { AegisEnvironment } from '../app/core/config/app-config';

/**
 * Local development configuration. clientSecret is a placeholder value only
 * — it is never a real secret, and even a real one would be visible in the
 * browser bundle/network tab once shipped (see README.md "Client credential
 * limitation"). Replace with the real dev clientId/clientSecret provisioned
 * for this application before running against a live backend.
 *
 * apiBaseUrl is intentionally empty (relative requests) rather than
 * 'http://localhost:8080'. `ng serve` forwards /api and /actuator to
 * localhost:8080 itself via proxy.conf.json (see angular.json's serve
 * options) — the browser only ever talks to localhost:4200, so no CORS
 * preflight happens at all. This is a dev-only mechanism; it does not
 * exist once `ng build` output is deployed, where a real backend CORS
 * config (or same-origin reverse proxy) is still required — see README.md
 * "CORS — outside this project's scope, but blocking".
 */
export const environment: AegisEnvironment = {
  production: false,
  apiBaseUrl: '',
  clientId: 'aegis-web',
  clientSecret: 'REPLACE_WITH_DEV_CLIENT_SECRET',
};
