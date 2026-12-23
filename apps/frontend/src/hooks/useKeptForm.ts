import { useEffect, useRef } from 'react';

const kept = new Map<string, unknown>();
const warnings = new Set<(e: BeforeUnloadEvent) => void>();

export function dropKeptForm(key: string) {
  kept.delete(key);
  try { sessionStorage.removeItem(key); } catch {}
}
export function clearKeptForms() {
  kept.clear();
  warnings.forEach((w) => window.removeEventListener('beforeunload', w));
  warnings.clear();
  try { Object.keys(sessionStorage).filter((k) => k.startsWith('kept:')).forEach((k) => sessionStorage.removeItem(k)); } catch {}
}
export function keepFor(owner: string) {
  try {
    const last = sessionStorage.getItem('kept-owner');
    if (last && last !== owner) clearKeptForms();
    sessionStorage.setItem('kept-owner', owner);
  } catch {}
}
export function hasKeptForm(key: string) {
  try { return kept.has(key) || sessionStorage.getItem(key) !== null; } catch { return kept.has(key); }
}

/** key: null until an edit form has been filled from the server. */
export function useKeptForm<T>(key: string | null, value: T, restore: (v: T) => void, dirty: boolean, store: 'tab' | 'memory') {
  const loaded = useRef<string | null>(null);
  const wasDirty = useRef(false);
  const done = useRef(false);
  useEffect(() => {
    if (!key || loaded.current === key) return;
    loaded.current = key;
    let v = kept.get(key) as T | undefined;
    if (v === undefined && store === 'tab') {
      try { v = JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined; } catch {}
    }
    if (v !== undefined) restore(v);
  }, [key]);
  useEffect(() => {
    if (!key) return;
    if (!dirty) {
      if (wasDirty.current) dropKeptForm(key);
      wasDirty.current = false;
      done.current = false;
      return;
    }
    if (done.current) return;
    wasDirty.current = true;
    kept.set(key, value);
    if (store === 'tab') { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {} }
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    warnings.add(warn);
    return () => { warnings.delete(warn); window.removeEventListener('beforeunload', warn); };
  }, [key, value, dirty]);
  return () => { done.current = true; if (key) dropKeptForm(key); };
}
