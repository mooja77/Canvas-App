/**
 * Default-OFF frontend switch for QC-TRIAL-CONFIRM-1.
 * Set VITE_QC_TRIAL_CONFIRM_ENABLED=true at build time to enable the compact
 * non-covering "Confirm your email when you have a minute" line with "Send again".
 */
export function isTrialConfirmUiEnabled(): boolean {
  return import.meta.env.VITE_QC_TRIAL_CONFIRM_ENABLED === 'true';
}
