// STUB — owned by T1. Keep these signatures; replace the bodies.
// Injectable clock; calendar facts are local dates in Asia/Kuala_Lumpur (03 §5).
export const TIME_ZONE = 'Asia/Kuala_Lumpur';

export interface Clock { now(): Date }

export const systemClock: Clock = {
  now(): Date { throw new Error('not implemented: owned by T1'); },
};

/** `YYYY-MM-DD` of `at` in Asia/Kuala_Lumpur. */
export function localDate(at: Date): string {
  void at;
  throw new Error('not implemented: owned by T1');
}

/** `HH:mm` of `at` in Asia/Kuala_Lumpur. */
export function localTime(at: Date): string {
  void at;
  throw new Error('not implemented: owned by T1');
}
