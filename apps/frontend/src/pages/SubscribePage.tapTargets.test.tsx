import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SubscribePage from './SubscribePage';

vi.mock('../hooks/usePageMeta', () => ({ usePageMeta: vi.fn() }));
vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../services/api', () => ({
  publicEmailApi: {
    subscribeNewsletter: vi.fn(),
  },
}));
vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function mountSubscribePage() {
  return render(
    <MemoryRouter>
      <SubscribePage />
    </MemoryRouter>,
  );
}

describe('SubscribePage 44px tap targets and 16px inputs (default OFF switch)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps existing classes unchanged when VITE_MOBILE_SUBSCRIBE_44PX_ENABLED is unset', () => {
    mountSubscribePage();

    const emailInput = screen.getByLabelText(/Email address/i);
    const consentCheckbox = screen.getByRole('checkbox');
    const consentLabel = consentCheckbox.closest('label');
    const subscribeButton = screen.getByRole('button', { name: 'Subscribe' });
    const copyButton = screen.getByRole('button', { name: 'Copy' });

    expect(emailInput.className).not.toContain('min-h-11');
    expect(emailInput.className).not.toContain('text-base');
    expect(emailInput.className).not.toContain('sm:text-sm');
    expect(consentLabel?.className).not.toContain('min-h-11');
    expect(subscribeButton.className).not.toContain('min-h-11');
    expect(copyButton.className).not.toContain('min-h-11');
  });

  it('keeps existing classes unchanged when VITE_MOBILE_SUBSCRIBE_44PX_ENABLED is not "true"', () => {
    vi.stubEnv('VITE_MOBILE_SUBSCRIBE_44PX_ENABLED', 'false');
    mountSubscribePage();

    const emailInput = screen.getByLabelText(/Email address/i);
    const consentCheckbox = screen.getByRole('checkbox');
    const consentLabel = consentCheckbox.closest('label');
    const subscribeButton = screen.getByRole('button', { name: 'Subscribe' });
    const copyButton = screen.getByRole('button', { name: 'Copy' });

    expect(emailInput.className).not.toContain('min-h-11');
    expect(emailInput.className).not.toContain('text-base');
    expect(consentLabel?.className).not.toContain('min-h-11');
    expect(subscribeButton.className).not.toContain('min-h-11');
    expect(copyButton.className).not.toContain('min-h-11');
  });

  it('applies min-h-11 and text-base sm:text-sm on email input and min-h-11 on controls when enabled', () => {
    vi.stubEnv('VITE_MOBILE_SUBSCRIBE_44PX_ENABLED', 'true');
    mountSubscribePage();

    const emailInput = screen.getByLabelText(/Email address/i);
    const consentCheckbox = screen.getByRole('checkbox');
    const consentLabel = consentCheckbox.closest('label');
    const subscribeButton = screen.getByRole('button', { name: 'Subscribe' });
    const copyButton = screen.getByRole('button', { name: 'Copy' });

    expect(emailInput.className).toContain('min-h-11');
    expect(emailInput.className).toContain('text-base');
    expect(emailInput.className).toContain('sm:text-sm');
    expect(consentLabel?.className).toContain('min-h-11');
    expect(subscribeButton.className).toContain('min-h-11');
    expect(copyButton.className).toContain('min-h-11');
  });
});
