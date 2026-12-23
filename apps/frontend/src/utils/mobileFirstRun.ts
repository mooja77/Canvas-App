const PROTECTED_WORKSPACE_PREFIXES = ['/canvas', '/team', '/repository', '/account'] as const;

export function isMobileFirstRunEnabled(): boolean {
  return import.meta.env?.VITE_MOBILE_FIRST_RUN_ENABLED === 'true';
}

export function isProtectedWorkspacePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return PROTECTED_WORKSPACE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}
