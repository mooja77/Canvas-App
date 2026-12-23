import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import TierCardV2 from './TierCardV2';

describe('TierCardV2 44px mobile tap targets switch', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default CTA container classes when the switch is unset', () => {
    render(
      <TierCardV2
        name="Free"
        price="$0"
        audience="For trying it out"
        features={['2 canvases', '10 codes']}
        cta={<button type="button">Start free</button>}
      />,
    );

    const ctaWrapper = screen.getByRole('button', { name: 'Start free' }).parentElement;
    expect(ctaWrapper).not.toBeNull();
    expect(ctaWrapper?.className).toBe('mt-auto');
  });

  it('keeps default CTA container classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_TIER_CARD_44PX_ENABLED', 'false');
    render(
      <TierCardV2
        name="Institutions"
        price="Custom"
        audience="For departments"
        features={['Volume licensing']}
        cta={<a href="mailto:research@qualcanvas.com">Email the research desk</a>}
      />,
    );

    const ctaWrapper = screen.getByRole('link', { name: 'Email the research desk' }).parentElement;
    expect(ctaWrapper).not.toBeNull();
    expect(ctaWrapper?.className).toBe('mt-auto');
  });

  it('applies 44px touch target classes for button and link CTAs when enabled', () => {
    vi.stubEnv('VITE_MOBILE_TIER_CARD_44PX_ENABLED', 'true');
    render(
      <>
        <TierCardV2
          name="Pro"
          price="$15"
          audience="For one researcher"
          features={['Unlimited canvases']}
          cta={<button type="button">Start Pro</button>}
        />
        <TierCardV2
          name="Institutions"
          price="Custom"
          audience="For departments"
          features={['Volume licensing']}
          cta={<a href="mailto:research@qualcanvas.com">Email the research desk</a>}
        />
      </>,
    );

    const buttonWrapper = screen.getByRole('button', { name: 'Start Pro' }).parentElement;
    const linkWrapper = screen.getByRole('link', { name: 'Email the research desk' }).parentElement;

    expect(buttonWrapper?.className).toContain('[&_button]:min-h-11');
    expect(buttonWrapper?.className).toContain('[&_a]:min-h-11');
    expect(linkWrapper?.className).toContain('[&_a]:min-h-11');
    expect(linkWrapper?.className).toContain('[&_button]:min-h-11');
  });
});
