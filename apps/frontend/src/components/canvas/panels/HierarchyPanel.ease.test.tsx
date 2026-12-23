import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CanvasQuestion } from '@qualcanvas/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HierarchyPanel from './HierarchyPanel';

const state = vi.hoisted(() => ({ updateQuestion: vi.fn(), activeCanvas: { myRole: 'owner' } }));
const questions = [
  { id: 'travel', text: 'Travel' },
  { id: 'bus', text: 'Bus', parentQuestionId: 'travel' },
  { id: 'late', text: 'Late bus', parentQuestionId: 'bus' },
  { id: 'work', text: 'Work' },
] as CanvasQuestion[];

vi.mock('../../../stores/canvasStore', () => ({
  useCanvasStore: (select: (value: typeof state) => unknown) => select(state),
  useCanvasQuestions: () => questions,
  useCanvasCodings: () => [],
}));

beforeEach(() => {
  state.activeCanvas.myRole = 'owner';
  state.updateQuestion.mockReset().mockResolvedValue(undefined);
  vi.stubEnv('VITE_EASE_QUALCANVAS_07', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('moving codes without dragging', () => {
  it('keeps the old controls by default and hides write controls from viewers', () => {
    vi.stubEnv('VITE_EASE_QUALCANVAS_07', '');
    const initial = render(<HierarchyPanel onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Code Hierarchy' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Move Travel' })).not.toBeInTheDocument();
    initial.unmount();
    vi.stubEnv('VITE_EASE_QUALCANVAS_07', 'true');
    state.activeCanvas.myRole = 'viewer';
    render(<HierarchyPanel onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Move Travel' })).not.toBeInTheDocument();
  });

  it('excludes the code and all codes under it, then saves through the existing update', async () => {
    render(<HierarchyPanel onClose={vi.fn()} />);
    const move = screen.getByRole('button', { name: 'Move Travel' });
    fireEvent.click(move);
    const picker = screen.getByRole('combobox', { name: 'Move Travel under' });
    expect(picker).toHaveFocus();
    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose where to move it', 'Work']);
    expect(screen.getByRole('button', { name: 'Move code' })).toBeDisabled();
    fireEvent.change(picker, { target: { value: 'work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move code' }));
    await waitFor(() => expect(move).toHaveFocus());
    expect(state.updateQuestion).toHaveBeenCalledExactlyOnceWith('travel', { parentQuestionId: 'work' });
  });

  it('keeps the destination after a failed move and allows moving back to the top level', async () => {
    state.updateQuestion.mockRejectedValueOnce(new Error('Offline'));
    render(<HierarchyPanel onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Bus' }));
    const picker = screen.getByRole('combobox', { name: 'Move Bus under' });
    fireEvent.change(picker, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again.');
    expect(picker).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Move code' }));
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    expect(state.updateQuestion).toHaveBeenCalledTimes(2);
    expect(state.updateQuestion).toHaveBeenLastCalledWith('bus', { parentQuestionId: null });
  });
});
