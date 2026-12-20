import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Screen1_Personalization from './Screen1_Personalization';

vi.mock('../../utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../../utils/transcriptFileText', () => ({
  FIRST_TRANSCRIPT_ACCEPT: '.txt',
  readFirstTranscript: vi.fn(async () => ({ title: 'Interview', content: 'I liked the new schedule.' })),
}));

afterEach(() => vi.unstubAllEnvs());

describe('interview-first setup', () => {
  const setup = () => {
    const callbacks = { onContinue: vi.fn(), onSkip: vi.fn(), onPasteTranscript: vi.fn() };
    render(<Screen1_Personalization {...callbacks} />);
    return callbacks;
  };

  it('uses the original starting screen by default', () => {
    vi.stubEnv('VITE_EASE_QUALCANVAS_02', '');
    setup();
    expect(screen.getByRole('heading', { name: "Let's tailor your workspace" })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeVisible();
  });

  it('starts from pasted text without asking the setup questions', async () => {
    vi.stubEnv('VITE_EASE_QUALCANVAS_02', 'true');
    const { onContinue, onPasteTranscript } = setup();
    expect(screen.getByRole('heading', { name: 'Start with an interview or file' })).toBeVisible();
    expect(screen.getByText('Personalize my workspace').closest('details')).not.toHaveAttribute('open');
    const start = screen.getByRole('button', { name: 'Open interview and add a code' });
    expect(start).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Paste your interview'), {
      target: { value: 'I found the new rota online.' },
    });
    fireEvent.click(start);
    await screen.findByRole('button', { name: 'Open interview and add a code' });
    expect(onPasteTranscript).toHaveBeenCalledWith('I found the new rota online.');
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('keeps the file shortcut and optional template answers', async () => {
    vi.stubEnv('VITE_EASE_QUALCANVAS_02', 'true');
    const { onContinue, onPasteTranscript } = setup();
    fireEvent.change(screen.getByLabelText('Choose a file'), {
      target: { files: [new File(['I liked the new schedule.'], 'interview.txt')] },
    });
    await screen.findByRole('button', { name: 'Open interview and add a code' });
    expect(onPasteTranscript).toHaveBeenCalledWith('I liked the new schedule.', 'Interview');

    expect(screen.getByRole('button', { name: 'Interviews', hidden: true })).toHaveAttribute('aria-pressed', 'true');
    screen.getByText('Personalize my workspace').closest('details')!.open = true;
    fireEvent.change(screen.getByLabelText(/What are you researching/), { target: { value: 'Shift swaps' } });
    fireEvent.click(screen.getByRole('button', { name: 'Field notes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Browse templates' }));
    expect(onContinue).toHaveBeenCalledWith({ researchTopic: 'Shift swaps', method: 'field_notes' });
  });
});
