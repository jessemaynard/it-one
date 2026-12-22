import { useSyncExternalStore } from 'react';

export function createStore<S extends object>(initial: S) {
  let state = initial;
  const listeners = new Set<() => void>();
  const get = () => state;
  const set = (patch: Partial<S> | ((s: S) => Partial<S>)) => {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    for (const l of listeners) l();
  };
  const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
  /** Selector must return a value that is stable for an unchanged state. */
  const use = <T,>(sel: (s: S) => T) => useSyncExternalStore(subscribe, () => sel(state));
  return { get, set, subscribe, use };
}
