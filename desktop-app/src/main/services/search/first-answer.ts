/**
 * Several services asked at once, for a question only one of them can
 * answer. The rough extents of the federal states overlap, so a point near
 * a state border has two or three candidate services. Asked one after the
 * other, a service that is down holds up the one that knows the answer for
 * its whole timeout and every retry.
 */

export type FirstAnswer<T, A extends T = T> =
  | { accepted: A }
  /** Nothing was accepted: every outcome, in the order of the lookups. */
  | { accepted?: undefined; outcomes: PromiseSettledResult<T>[] };

/**
 * The first answer `accept` takes, as soon as it arrives, without waiting
 * for the other lookups; they run on and may still fill their caches. When
 * none is accepted, all outcomes once the last lookup has settled. Never
 * rejects.
 */
export function firstAccepted<T, A extends T>(
  lookups: readonly Promise<T>[],
  accept: (value: T) => value is A,
): Promise<FirstAnswer<T, A>>;
export function firstAccepted<T>(
  lookups: readonly Promise<T>[],
  accept: (value: T) => boolean,
): Promise<FirstAnswer<T>>;
export function firstAccepted<T>(
  lookups: readonly Promise<T>[],
  accept: (value: T) => boolean,
): Promise<FirstAnswer<T>> {
  return new Promise((resolve) => {
    const outcomes = new Array<PromiseSettledResult<T>>(lookups.length);
    let open = lookups.length;
    if (open === 0) resolve({ outcomes });
    const settle = (index: number, outcome: PromiseSettledResult<T>): void => {
      outcomes[index] = outcome;
      open -= 1;
      if (outcome.status === "fulfilled" && accept(outcome.value)) {
        resolve({ accepted: outcome.value });
      } else if (open === 0) {
        resolve({ outcomes });
      }
    };
    lookups.forEach((lookup, index) => {
      lookup.then(
        (value) => settle(index, { status: "fulfilled", value }),
        (reason: unknown) => settle(index, { status: "rejected", reason }),
      );
    });
  });
}
