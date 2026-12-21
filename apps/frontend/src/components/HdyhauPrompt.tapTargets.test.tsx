import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const { mockApi } = vi.hoisted(() => ({
  mockApi: { get: vi.fn(), answer: vi.fn(), skip: vi.fn() },
}));

vi.mock('../services/hdyhauApi', () => ({ hdyhauApi: mockApi }));

import HdyhauPrompt from './HdyhauPrompt';

describe('HdyhauPrompt 44px tap targets and 16px mobile input switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.get.mockResolvedValue({ data: { data: { ask: true } } });
    mockApi.answer.mockResolvedValue({ data: { data: { recorded: true } } });
    mockApi.skip.mockResolvedValue({ data: { data: { recorded: true } } });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default button and input classes when the switch is off', async () => {
    vi.stubEnv('VITE_MOBILE_HDYHAU_PROMPT_44PX_ENABLED', 'false');
    render(<HdyhauPrompt />);

    const skip = await screen.findByRole('button', { name: 'Skip this question' });
    expect(skip.className).toBe(
      'rounded p-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800',
    );
    expect(skip.className).not.toContain('min-h-11');

    const option = screen.getByRole('button', { name: 'Google search' });
    expect(option.className).toBe(
      'rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-brand-600 hover:text-white dark:bg-gray-800 dark:text-gray-200',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    const input = screen.getByLabelText(/Where did you hear about us/);
    expect(input.className).toBe(
      'w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-white',
    );

    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit.className).toBe(
      'rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700',
    );
  });

  it('applies 44px tap targets and 16px mobile input text when enabled', async () => {
    vi.stubEnv('VITE_MOBILE_HDYHAU_PROMPT_44PX_ENABLED', 'true');
    render(<HdyhauPrompt />);

    const skip = await screen.findByRole('button', { name: 'Skip this question' });
    expect(skip.className).toContain('min-h-11');
    expect(skip.className).toContain('min-w-11');

    for (const name of [
      'ChatGPT or another AI assistant',
      'Google search',
      'A colleague, supervisor or friend',
      'A conference, course or research network',
      'Social media or YouTube',
      'Other',
    ]) {
      expect(screen.getByRole('button', { name }).className).toContain('min-h-11');
    }

    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    const input = screen.getByLabelText(/Where did you hear about us/);
    expect(input.className).toContain('min-h-11');
    expect(input.className).toContain('text-base');
    expect(input.className).toContain('sm:text-sm');

    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit.className).toContain('min-h-11');
  });
});
