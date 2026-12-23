export function isQcWalkEaseEnabled(): boolean {
  return import.meta.env?.VITE_QC_WALK_EASE_ENABLED === 'true';
}
