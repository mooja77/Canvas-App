import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { clearKeptForms, hasKeptForm, useKeptForm } from './useKeptForm';

describe('useKeptForm', () => {
  beforeEach(() => {
    clearKeptForms();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('warns and keeps a changed memo draft in memory', () => {
    renderHook(() =>
      useKeptForm('kept:memo:m1', { editContent: 'Notes', editTitle: 'Theme A' }, () => {}, true, 'memory'),
    );

    expect(hasKeptForm('kept:memo:m1')).toBe(true);
    expect(sessionStorage.getItem('kept:memo:m1')).toBeNull();

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('does not warn or keep when unchanged or cleared after save', () => {
    const { result, rerender } = renderHook(
      ({ dirty, content }) =>
        useKeptForm('kept:memo:m2', { editContent: content, editTitle: '' }, () => {}, dirty, 'memory'),
      { initialProps: { dirty: false, content: '' } },
    );

    expect(hasKeptForm('kept:memo:m2')).toBe(false);
    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    rerender({ dirty: true, content: 'Draft' });
    expect(hasKeptForm('kept:memo:m2')).toBe(true);

    act(() => {
      result.current();
    });
    expect(hasKeptForm('kept:memo:m2')).toBe(false);
  });
});
