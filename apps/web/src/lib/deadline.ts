export class DeadlineError extends Error {
  constructor(ms: number) {
    super(`No answer within ${ms} ms`)
    this.name = "DeadlineError"
  }
}

/**
 * The result of `work`, or a DeadlineError after `ms`. The work itself is not
 * cancelled. `onLate` receives it, already guarded against rejection, so the
 * caller can keep it alive.
 */
export function deadline<T>(
  work: Promise<T>,
  ms: number,
  onLate?: (settled: Promise<void>) => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onLate?.(work.then(() => undefined, () => undefined))
      reject(new DeadlineError(ms))
    }, ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}
