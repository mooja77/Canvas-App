import { useEffect, useRef } from 'react';

const kept = new Map<string, unknown>();
const warnings = new Set<(e: BeforeUnloadEvent) => void>();
let currentOwner: string | null = null;

export function dropKeptForm(key: string) {
  kept.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {}
}
export function clearKeptForms() {
  kept.clear();
  currentOwner = null;
  if (typeof window !== 'undefined') {
    warnings.forEach((w) => window.removeEventListener('beforeunload', w));
  }
  warnings.clear();
  try {
    sessionStorage.removeItem('kept-owner');
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith('kept:'))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {}
}
export function keepFor(owner: string | null | undefined) {
  if (!owner) {
    clearKeptForms();
    return;
  }
  let storedOwner: string | null = null;
  try {
    storedOwner = sessionStorage.getItem('kept-owner');
  } catch {}
  if ((currentOwner && currentOwner !== owner) || (storedOwner && storedOwner !== owner)) {
    clearKeptForms();
  }
  currentOwner = owner;
  try {
    sessionStorage.setItem('kept-owner', owner);
  } catch {}
}
export function hasKeptForm(key: string) {
  if (!currentOwner) return false;
  try {
    return kept.has(key) || sessionStorage.getItem(key) !== null;
  } catch {
    return kept.has(key);
  }
}

/** key: null until an edit form has been filled from the server. */
export function useKeptForm<T>(
  key: string | null,
  value: T,
  restore: (v: T) => void,
  dirty: boolean,
  store: 'tab' | 'memory',
) {
  const loaded = useRef<string | null>(null);
  const wasDirty = useRef(false);
  const done = useRef(false);
  useEffect(() => {
    if (!key || !currentOwner || loaded.current === key) return;
    loaded.current = key;
    let v = kept.get(key) as T | undefined;
    if (v === undefined && store === 'tab') {
      try {
        v = JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined;
      } catch {}
    }
    if (v !== undefined) restore(v);
  }, [key]);
  useEffect(() => {
    if (!key || !currentOwner) return;
    if (!dirty) {
      if (wasDirty.current) dropKeptForm(key);
      wasDirty.current = false;
      done.current = false;
      return;
    }
    if (done.current) return;
    wasDirty.current = true;
    kept.set(key, value);
    if (store === 'tab') {
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch {}
    }
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    warnings.add(warn);
    return () => {
      warnings.delete(warn);
      window.removeEventListener('beforeunload', warn);
    };
  }, [key, value, dirty]);
  return () => {
    done.current = true;
    if (key) dropKeptForm(key);
  };
}
