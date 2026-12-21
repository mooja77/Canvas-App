import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { submitFeedback, trackEvent } = vi.hoisted(() => ({
  submitFeedback: vi.fn(),
  trackEvent: vi.fn(),
}));

vi.mock('../services/pilotApi', () => ({ pilotApi: { submitFeedback } }));
vi.mock('../utils/analytics', () => ({ trackEvent }));
vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import PilotPage from './PilotPage';

function mountPilot() {
  return render(
    <MemoryRouter>
      <PilotPage />
    </MemoryRouter>,
  );
}

describe('PilotPage 44px tap targets and 16px inputs (default OFF switch)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submitFeedback.mockResolvedValue({ data: { success: true } });
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps existing classes unchanged on the form view when VITE_MOBILE_PILOT_44PX_ENABLED is unset', () => {
    mountPilot();

    const roleSelect = screen.getByLabelText(/your role/i);
    const sectorInput = screen.getByLabelText(/sector or discipline/i);
    const experienceSelect = screen.getByLabelText(/previous qualcanvas experience/i);
    const taskSelect = screen.getByLabelText(/1\. create a project result/i);
    const hardestTextArea = screen.getByLabelText(/where did you hesitate/i);
    const scorePill = screen.getByLabelText('8').nextElementSibling as HTMLElement;
    const emailInput = screen.getByLabelText(/^email address$/i);
    const consentLabel = screen.getByLabelText(/i consent to qualcanvas storing this email/i).closest('label')!;
    const submitButton = screen.getByRole('button', { name: /submit pilot feedback/i });

    for (const el of [roleSelect, sectorInput, experienceSelect, taskSelect, hardestTextArea, emailInput]) {
      expect(el.className).not.toContain('min-h-11');
      expect(el.className).not.toContain('text-base');
    }
    expect(scorePill.className).toContain('h-10 w-10');
    expect(scorePill.className).not.toContain('h-11 w-11');
    expect(scorePill.className).not.toContain('min-h-11');
    expect(consentLabel.className).not.toContain('min-h-11');
    expect(submitButton.className).not.toContain('min-h-11');
  });

  it('keeps existing classes unchanged on the submitted view when switch is unset', async () => {
    mountPilot();

    fireEvent.change(screen.getByLabelText(/your role/i), { target: { value: 'postgraduate-researcher' } });
    fireEvent.change(screen.getByLabelText(/previous qualcanvas experience/i), { target: { value: 'first-time' } });
    fireEvent.click(screen.getByLabelText('8'));
    fireEvent.click(screen.getByRole('button', { name: /submit pilot feedback/i }));

    await waitFor(() => expect(screen.getByRole('link', { name: /continue with training/i })).toBeInTheDocument());

    const trainingLink = screen.getByRole('link', { name: /continue with training/i });
    const homeLink = screen.getByRole('link', { name: /return home/i });

    expect(trainingLink.className).not.toContain('min-h-11');
    expect(trainingLink.className).not.toContain('inline-flex');
    expect(homeLink.className).not.toContain('min-h-11');
    expect(homeLink.className).not.toContain('inline-flex');
  });

  it('applies min-h-11 and text-base sm:text-sm on form controls and 44px tap targets when enabled', () => {
    vi.stubEnv('VITE_MOBILE_PILOT_44PX_ENABLED', 'true');
    mountPilot();

    const roleSelect = screen.getByLabelText(/your role/i);
    const sectorInput = screen.getByLabelText(/sector or discipline/i);
    const experienceSelect = screen.getByLabelText(/previous qualcanvas experience/i);
    const taskSelects = screen.getAllByRole('combobox', { name: /result$/i });
    const textareas = screen.getAllByRole('textbox').filter((el) => el.tagName === 'TEXTAREA');
    const scorePill = screen.getByLabelText('8').nextElementSibling as HTMLElement;
    const emailInput = screen.getByLabelText(/^email address$/i);
    const consentLabel = screen.getByLabelText(/i consent to qualcanvas storing this email/i).closest('label')!;
    const submitButton = screen.getByRole('button', { name: /submit pilot feedback/i });

    for (const el of [roleSelect, sectorInput, experienceSelect, ...taskSelects, ...textareas, emailInput]) {
      expect(el.className).toContain('min-h-11');
      expect(el.className).toContain('text-base');
      expect(el.className).toContain('sm:text-sm');
    }
    expect(scorePill.className).toContain('h-11 w-11');
    expect(scorePill.className).toContain('min-h-11');
    expect(consentLabel.className).toContain('min-h-11');
    expect(submitButton.className).toContain('min-h-11');
  });

  it('applies inline-flex and min-h-11 to submitted view CTAs when enabled', async () => {
    vi.stubEnv('VITE_MOBILE_PILOT_44PX_ENABLED', 'true');
    mountPilot();

    fireEvent.change(screen.getByLabelText(/your role/i), { target: { value: 'postgraduate-researcher' } });
    fireEvent.change(screen.getByLabelText(/previous qualcanvas experience/i), { target: { value: 'first-time' } });
    fireEvent.click(screen.getByLabelText('8'));
    fireEvent.click(screen.getByRole('button', { name: /submit pilot feedback/i }));

    await waitFor(() => expect(screen.getByRole('link', { name: /continue with training/i })).toBeInTheDocument());

    const trainingLink = screen.getByRole('link', { name: /continue with training/i });
    const homeLink = screen.getByRole('link', { name: /return home/i });

    expect(trainingLink.className).toContain('inline-flex');
    expect(trainingLink.className).toContain('min-h-11');
    expect(homeLink.className).toContain('inline-flex');
    expect(homeLink.className).toContain('min-h-11');
  });
});
