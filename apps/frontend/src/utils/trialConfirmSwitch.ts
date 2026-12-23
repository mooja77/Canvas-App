/**
 * Default-OFF frontend switch for QC-TRIAL-CONFIRM-1.
 * Built with VITE_QC_TRIAL_CONFIRM_ENABLED=1 (the same value as the server's
 * QC_TRIAL_CONFIRM_ENABLED; deploy-frontend.yml passes it) to enable the compact
 * non-covering "Confirm your email when you have a minute" line with "Send again".
 */
export function isTrialConfirmUiEnabled(): boolean {
  return import.meta.env.VITE_QC_TRIAL_CONFIRM_ENABLED === '1';
}
