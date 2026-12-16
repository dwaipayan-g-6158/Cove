import type { ComponentType } from "react";

/** A page module that remembers itself once loaded, so asking again can answer at once. */
export function remembered<M>(importer: () => Promise<M>) {
  let mod: M | undefined;
  return {
    load: () => importer().then((m) => (mod = m)),
    peek: () => mod,
  };
}

/** Already done: its then() runs the callback straight away, so React.lazy reads the value without suspending. */
function resolved<T>(value: T): PromiseLike<T> {
  return {
    then(onfulfilled) {
      return Promise.resolve(onfulfilled ? onfulfilled(value) : value) as never;
    },
  };
}

/**
 * What React.lazy calls to get a page. A page whose module is already loaded (the idle prefetch, or an earlier visit) is returned at once:
 * suspending even for a moment would show the loading state for React's minimum of about 300 ms. Otherwise the module is loaded, through
 * `recover` (which reloads the tab when the script is gone).
 */
export function pageLoader<M, P>(
  src: { load: () => Promise<M>; peek: () => M | undefined },
  pick: (m: M) => ComponentType<P>,
  recover: (load: () => Promise<{ default: ComponentType<P> }>) => () => Promise<{ default: ComponentType<P> }>,
): () => PromiseLike<{ default: ComponentType<P> }> {
  return () => {
    const m = src.peek();
    if (m) return resolved({ default: pick(m) });
    return recover(() => src.load().then((loaded) => ({ default: pick(loaded) })))();
  };
}
