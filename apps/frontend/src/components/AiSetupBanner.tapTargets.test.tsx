import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const { authState, uiState, aiConfigState } = vi.hoisted(() => ({
  authState: {
    authType: 'email' as 'email' | 'legacy' | null,
  },
  uiState: {
    featureDiscovery: { aiPromptSeen: false },
    markFeatureSeen: vi.fn(),
  },
  aiConfigState: {
    configured: false,
    loaded: true,
    fetchConfig: vi.fn(),
    openWizard: vi.fn(),
  },
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: (selector: (s: typeof authState) => unknown) => selector(authState),
}));
vi.mock('../stores/uiStore', () => ({
  useUIStore: (selector: (s: typeof uiState) => unknown) => selector(uiState),
}));
vi.mock('../stores/aiConfigStore', () => ({
  useAiConfigStore: () => aiConfigState,
}));
vi.mock('../hooks/useCanvasPlan', () => ({
  useCanvasPlanLimits: () => ({ aiEnabled: true }),
}));
vi.mock('./ai/AiCodingSample', () => ({
  default: () => <div>Worked sample preview</div>,
}));

import AiSetupBanner from './AiSetupBanner';

describe('AiSetupBanner 44px mobile tap targets switch', () => {
  beforeEach(() => {
    authState.authType = 'email';
    uiState.featureDiscovery.aiPromptSeen = false;
    aiConfigState.configured = false;
    aiConfigState.loaded = true;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default button classes when the switch is unset', () => {
    render(<AiSetupBanner />);

    const connectBtn = screen.getByRole('button', { name: 'Connect your AI account' });
    const sampleBtn = screen.getByRole('button', { name: 'See worked sample (no key)' });
    const dismissBtn = screen.getByRole('button', { name: 'Dismiss AI setup banner' });

    expect(connectBtn.className).toBe('font-medium underline hover:no-underline');
    expect(sampleBtn.className).toBe('font-medium underline hover:no-underline');
    expect(dismissBtn.className).toBe(
      'rounded p-0.5 text-indigo-600 hover:bg-indigo-100 dark:text-indigo-400 dark:hover:bg-indigo-800/50',
    );

    fireEvent.click(sampleBtn);
    const closeModalBtn = screen.getByRole('button', { name: 'Close worked sample' });
    expect(closeModalBtn.className).toBe(
      'rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200',
    );
  });

  it('keeps default button classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_AI_SETUP_BANNER_44PX_ENABLED', 'false');
    render(<AiSetupBanner />);

    const connectBtn = screen.getByRole('button', { name: 'Connect your AI account' });
    const sampleBtn = screen.getByRole('button', { name: 'See worked sample (no key)' });
    const dismissBtn = screen.getByRole('button', { name: 'Dismiss AI setup banner' });

    expect(connectBtn.className).not.toContain('min-h-11');
    expect(sampleBtn.className).not.toContain('min-h-11');
    expect(dismissBtn.className).not.toContain('min-h-11');
    expect(dismissBtn.className).not.toContain('min-w-11');
  });

  it('applies 44px touch target classes to banner and modal controls when enabled', () => {
    vi.stubEnv('VITE_MOBILE_AI_SETUP_BANNER_44PX_ENABLED', 'true');
    render(<AiSetupBanner />);

    const connectBtn = screen.getByRole('button', { name: 'Connect your AI account' });
    const sampleBtn = screen.getByRole('button', { name: 'See worked sample (no key)' });
    const dismissBtn = screen.getByRole('button', { name: 'Dismiss AI setup banner' });

    expect(connectBtn.className).toContain('inline-flex');
    expect(connectBtn.className).toContain('min-h-11');
    expect(connectBtn.className).toContain('items-center');

    expect(sampleBtn.className).toContain('inline-flex');
    expect(sampleBtn.className).toContain('min-h-11');
    expect(sampleBtn.className).toContain('items-center');

    expect(dismissBtn.className).toContain('inline-flex');
    expect(dismissBtn.className).toContain('min-h-11');
    expect(dismissBtn.className).toContain('min-w-11');
    expect(dismissBtn.className).toContain('items-center');
    expect(dismissBtn.className).toContain('justify-center');

    fireEvent.click(sampleBtn);
    const closeModalBtn = screen.getByRole('button', { name: 'Close worked sample' });
    expect(closeModalBtn.className).toContain('inline-flex');
    expect(closeModalBtn.className).toContain('min-h-11');
    expect(closeModalBtn.className).toContain('min-w-11');
    expect(closeModalBtn.className).toContain('items-center');
    expect(closeModalBtn.className).toContain('justify-center');
  });
});
