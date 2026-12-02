import type { AuthMethods, User } from '../api';

const HOSTED_SUFFIX = '.vercel.app';
const PRODUCTION_HOST = 'omnidoc-silk.vercel.app';
const DEFAULT_ADMIN_EMAIL = 'muditagrawal03@gmail.com';

/** True when built/served as a hosted multi-user web front end (e.g. Vercel). */
export function isHostedFrontend(): boolean {
  if (import.meta.env.VITE_HOSTED === '1') return true;
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith(HOSTED_SUFFIX);
}

/** Email addresses permitted to open the Admin view when restricted on the front end. */
export function allowedAdminEmails(): string[] {
  const configured = ((import.meta.env.VITE_ADMIN_EMAIL as string | undefined) || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (configured.length) return configured;
  if (typeof window !== 'undefined' && window.location.hostname === PRODUCTION_HOST) {
    return [DEFAULT_ADMIN_EMAIL];
  }
  return [];
}

/**
 * Whether the current user may view the Admin tab and AdminView.
 * Never treats a failed/offline auth check or hosted unauthenticated state as admin.
 */
export function canAccessAdmin(user: User | null, methods: AuthMethods | null): boolean {
  if (!methods) return false;
  const allowList = allowedAdminEmails();
  if (!methods.accounts) {
    return !isHostedFrontend() && allowList.length === 0;
  }
  if (!user || user.kind === 'guest' || !user.admin) return false;
  if (!allowList.length) return true;
  return allowList.includes((user.email || '').trim().toLowerCase());
}

/** Whether a non-admin signed-in user may claim admin with the server setup code. */
export function canClaimAdmin(user: User | null, methods: AuthMethods | null): boolean {
  if (!methods?.accounts || !user || user.kind === 'guest') return false;
  if (canAccessAdmin(user, methods)) return false;
  if (methods.admin_claim === false) return false;
  return allowedAdminEmails().length === 0;
}
