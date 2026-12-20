import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ParagraphCoding from './ParagraphCoding';

describe('coding by paragraph', () => {
  const content = '  First paragraph.\r\n\r\n  The rota was clear. It was easy to swap shifts.  ';

  it('codes a whole paragraph using its original offsets and skips blank lines', () => {
    const onChoose = vi.fn();
    render(<ParagraphCoding content={content} onChoose={onChoose} />);
    expect(screen.getAllByRole('button', { name: /Code this paragraph/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Code this paragraph (2)' }));
    const passage = screen.getByLabelText<HTMLTextAreaElement>('Passage to code');
    expect(passage).toHaveFocus();
    expect(passage.selectionStart).toBe(0);
    expect(passage.selectionEnd).toBe(passage.value.length);
    fireEvent.click(screen.getByRole('button', { name: 'Choose a code' }));
    const start = content.indexOf('The rota');
    expect(onChoose).toHaveBeenCalledWith(start, start + passage.value.length, expect.any(HTMLButtonElement));
  });

  it('narrows to one sentence without dragging, and lets the owner adjust that selection', () => {
    const onChoose = vi.fn();
    render(<ParagraphCoding content={content} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Code this paragraph (2)' }));
    const sentence = screen.getByLabelText('Pick a sentence');
    fireEvent.change(sentence, { target: { value: '20' } });
    const passage = screen.getByLabelText<HTMLTextAreaElement>('Passage to code');
    const start = content.indexOf('It was easy');
    const end = start + 'It was easy to swap shifts.'.length;
    fireEvent.click(screen.getByRole('button', { name: 'Choose a code' }));
    expect(onChoose).toHaveBeenLastCalledWith(start, end, expect.any(HTMLButtonElement));

    passage.setSelectionRange(23, 32);
    fireEvent.click(screen.getByRole('button', { name: 'Choose a code' }));
    expect(onChoose).toHaveBeenLastCalledWith(
      content.indexOf('was easy'),
      content.indexOf('was easy') + 8,
      expect.any(HTMLButtonElement),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to paragraphs' }));
    expect(screen.getByRole('button', { name: 'Code this paragraph (2)' })).toHaveFocus();
  });
});
