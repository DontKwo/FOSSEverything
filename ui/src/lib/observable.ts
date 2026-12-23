import { useEffect, useState } from 'react';

export interface Observable<T> {
  get: () => T;
  set: (next: T) => void;
  update: (fn: (prev: T) => T) => void;
  subscribe: (listener: (val: T) => void) => () => void;
}

export function createObservable<T>(initial: T): Observable<T> {
  let current = initial;
  const listeners = new Set<(val: T) => void>();

  return {
    get: (): T => current,
    set: (next: T): void => {
      if (Object.is(current, next)) {
        return;
      }
      current = next;
      for (const listener of listeners) {
        listener(current);
      }
    },
    update: (fn: (prev: T) => T): void => {
      const next = fn(current);
      if (Object.is(current, next)) {
        return;
      }
      current = next;
      for (const listener of listeners) {
        listener(current);
      }
    },
    subscribe: (listener: (val: T) => void): (() => void) => {
      listeners.add(listener);
      listener(current);
      return (): void => {
        listeners.delete(listener);
      };
    },
  };
}

export function useObservable<T>(obs: Observable<T>): T {
  const [val, setVal] = useState<T>(() => obs.get());
  useEffect(() => obs.subscribe(setVal), [obs]);
  return val;
}
