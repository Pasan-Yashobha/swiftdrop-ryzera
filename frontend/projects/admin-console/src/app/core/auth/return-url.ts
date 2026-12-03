import { UserRole } from '../models/auth.model';

/** Where an admin lands after signing in when no (usable) return URL was given. */
export const DEFAULT_LANDING = '/admin/notifications';
/** Where a dispatcher lands: the reports dashboard is the only console page that role may open. */
export const REPORTS_LANDING = '/admin/reports';
const PUBLIC_PAGES = ['/login', '/not-authorised'];

/**
 * Accepts a `returnUrl` only when it is an in-app path, so a crafted login link cannot bounce the user
 * to another site. Anything else (or a public page, which would loop) falls back to the default landing.
 */
export function safeReturnUrl(candidate: string | null | undefined): string {
  if (
    !candidate ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\')
  ) {
    return DEFAULT_LANDING;
  }
  const path = candidate.split(/[?#]/)[0];
  return PUBLIC_PAGES.includes(path) ? DEFAULT_LANDING : candidate;
}

/**
 * Where a user goes right after signing in: admins to the (safe) return URL, dispatchers to the reports
 * dashboard (or back to a reports page they came from), everyone else to the "not authorised" page.
 */
export function postLoginUrl(role: UserRole, candidate: string | null | undefined): string {
  if (role === 'ADMIN') {
    return safeReturnUrl(candidate);
  }
  if (role === 'DISPATCHER') {
    const target = safeReturnUrl(candidate);
    const path = target.split(/[?#]/)[0];
    return path === REPORTS_LANDING || path.startsWith(`${REPORTS_LANDING}/`)
      ? target
      : REPORTS_LANDING;
  }
  return '/not-authorised';
}
