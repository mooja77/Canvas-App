import { afterEach, expect, it, vi } from 'vitest';
import { isTrialConfirmUiEnabled } from './trialConfirmSwitch';

afterEach(() => vi.unstubAllEnvs());

it.each([
  ['1', true],
  ['', false],
  ['0', false],
  [undefined, false],
])('reads the same value as the server switch: %s', (value, on) => {
  vi.stubEnv('VITE_QC_TRIAL_CONFIRM_ENABLED', value);
  expect(isTrialConfirmUiEnabled()).toBe(on);
});
