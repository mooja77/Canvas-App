/**
 * Default-off switch for the QualCanvas whole-app phone walk fixes (22 Dec 2026).
 * Enable explicitly with VITE_QC_WALK_FIX_ENABLED=true.
 */
export function isQcWalkFixEnabled(): boolean {
  return import.meta.env.VITE_QC_WALK_FIX_ENABLED === 'true';
}
