import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const markFeatureSeen = vi.fn();
vi.mock('../stores/uiStore', () => ({
  useUIStore: (
    selector: (s: { featureDiscovery: Record<string, boolean>; markFeatureSeen: typeof markFeatureSeen }) => unknown,
  ) => selector({ featureDiscovery: {}, markFeatureSeen }),
}));

import FeatureTooltip from './FeatureTooltip';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  markFeatureSeen.mockReset();
});

describe('FeatureTooltip VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED', () => {
  it('keeps original dismiss button classes when switch is OFF (default)', () => {
    vi.stubEnv('VITE_E2E', '');
    vi.stubEnv('VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED', '');
    render(<FeatureTooltip feature="exportSeen" title="Tools" body="Pick a tool" />);
    act(() => {
      vi.advanceTimersByTime(350);
    });

    const btn = screen.getByRole('button', { name: 'Dismiss tip' });
    expect(btn.classList.contains('min-h-[44px]')).toBe(false);
    expect(btn.classList.contains('min-w-[44px]')).toBe(false);
  });

  it('applies 44x44px touch target to dismiss button when switch is ON', () => {
    vi.stubEnv('VITE_E2E', '');
    vi.stubEnv('VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED', 'true');
    render(<FeatureTooltip feature="exportSeen" title="Tools" body="Pick a tool" />);
    act(() => {
      vi.advanceTimersByTime(350);
    });

    const btn = screen.getByRole('button', { name: 'Dismiss tip' });
    expect(btn.classList.contains('min-h-[44px]')).toBe(true);
    expect(btn.classList.contains('min-w-[44px]')).toBe(true);
    expect(btn.getAttribute('type')).toBe('button');
  });
});
