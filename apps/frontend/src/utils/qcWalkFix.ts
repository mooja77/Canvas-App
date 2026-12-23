/**
 * Default-off switch for the QualCanvas whole-app phone walk fixes (22 Dec 2026).
 * Enable explicitly with VITE_QC_WALK_FIX_ENABLED=true.
 */
export function isQcWalkFixEnabled(): boolean {
  return import.meta.env.VITE_QC_WALK_FIX_ENABLED === 'true';
}

const AUTH_LOOP_PATHS = new Set(['/login', '/signin', '/sign-in', '/signup', '/sign-up', '/register']);

/**
 * Validates a post-login return path so it always stays on this site and never
 * loops back to a sign-in route. Preserves pathname, search (?...) and hash (#...).
 */
export function safeReturnPath(raw: string | null | undefined, fallback = '/canvas'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }
  try {
    const parsed = new URL(trimmed, 'https://qualcanvas.com');
    if (parsed.origin !== 'https://qualcanvas.com') return fallback;
    const normalizedPath = parsed.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    if (AUTH_LOOP_PATHS.has(normalizedPath)) return fallback;
    // Parsing tidies /./ and /../ away, which can leave // at the front.
    const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (path.startsWith('//') || path.startsWith('/\\')) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

/**
 * Builds the /login URL carrying the requested page (pathname + search + hash)
 * in ?next= when it differs from the default /canvas destination.
 */
export function loginUrlWithNext(pathname: string, search = '', hash = ''): string {
  const next = safeReturnPath(`${pathname}${search}${hash}`);
  return next === '/canvas' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}
