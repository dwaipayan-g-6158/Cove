/** A step that ran past its deadline. */
export class DeadlineError extends Error {
  override readonly name = "DeadlineError";
  constructor(label: string, ms: number) {
    super(`${label} took longer than ${ms} ms`);
  }
}

/**
 * Settles like `work`, or rejects with a DeadlineError after `ms`. On timeout `onTimeout` runs (for
 * example to drop a wedged connection), and a value that still arrives later goes to `onLate` so it
 * can be closed instead of leaking.
 */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  label: string,
  cleanup: { onTimeout?: () => void; onLate?: (value: T) => void } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      reject(new DeadlineError(label, ms));
      try {
        cleanup.onTimeout?.();
      } catch {
        /* cleanup is best effort */
      }
    }, ms);
    work.then(
      (value) => {
        if (!timedOut) {
          clearTimeout(timer);
          resolve(value);
          return;
        }
        try {
          cleanup.onLate?.(value);
        } catch {
          /* cleanup is best effort */
        }
      },
      (err) => {
        if (timedOut) return;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
