import { Effect } from 'effect';

/** Stays silent for `ms`; not at all when it is 0, negative or no number. */
export const pause = (ms: number) =>
  Number.isFinite(ms) && ms > 0 ? Effect.sleep(ms) : Effect.void;
