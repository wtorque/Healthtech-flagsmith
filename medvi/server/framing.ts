// Who may show this app in an iframe: itself and the OxiCareOS web app.
const DEFAULT_ORIGIN = 'http://localhost:3000';

/** Accepts a bare http(s) origin only, so a bad setting cannot inject extra CSP directives. */
export function oxicareOrigin(value = process.env.OXICARE_ORIGIN): string {
  try {
    const url = new URL(value || DEFAULT_ORIGIN);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : DEFAULT_ORIGIN;
  } catch {
    return DEFAULT_ORIGIN;
  }
}

export const frameAncestors = (value?: string) => `frame-ancestors 'self' ${oxicareOrigin(value ?? process.env.OXICARE_ORIGIN)}`;
