import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { clearKeptForms, hasKeptForm, keepFor, useKeptForm } from './useKeptForm';

describe('useKeptForm', () => {
  beforeEach(() => {
    clearKeptForms();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('warns and keeps a changed memo draft in memory', () => {
    keepFor('email:user-a');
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
    keepFor('email:user-a');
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

  it('clears drafts on sign-out so the next person sees a blank form', () => {
    keepFor('email:user-a');
    const first = renderHook(() =>
      useKeptForm('kept:memo:m3', { editContent: 'Private memo', editTitle: 'A' }, () => {}, true, 'memory'),
    );
    expect(hasKeptForm('kept:memo:m3')).toBe(true);
    first.unmount();

    clearKeptForms();
    keepFor('email:user-b');

    const restore = vi.fn();
    renderHook(() =>
      useKeptForm('kept:memo:m3', { editContent: '', editTitle: '' }, restore, false, 'memory'),
    );
    expect(hasKeptForm('kept:memo:m3')).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it('clears drafts when switching accounts or workspaces', () => {
    keepFor('legacy:workspace-a');
    const first = renderHook(() =>
      useKeptForm('kept:memo:m4', { editContent: 'Workspace A', editTitle: 'A' }, () => {}, true, 'memory'),
    );
    expect(hasKeptForm('kept:memo:m4')).toBe(true);
    first.unmount();

    keepFor('legacy:workspace-b');

    const restore = vi.fn();
    renderHook(() =>
      useKeptForm('kept:memo:m4', { editContent: '', editTitle: '' }, restore, false, 'memory'),
    );
    expect(hasKeptForm('kept:memo:m4')).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it('saves nothing and restores nothing when no owner is known', () => {
    sessionStorage.setItem('kept:memo:m5', JSON.stringify({ editContent: 'Stale', editTitle: '' }));
    const restore = vi.fn();
    renderHook(() =>
      useKeptForm('kept:memo:m5', { editContent: 'Unsaved', editTitle: 'X' }, restore, true, 'tab'),
    );

    expect(hasKeptForm('kept:memo:m5')).toBe(false);
    expect(restore).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('kept:memo:m5')).toBe(
      JSON.stringify({ editContent: 'Stale', editTitle: '' }),
    );
  });
});
