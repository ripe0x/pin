/**
 * Tells a contract's answer apart from a failure to ask.
 *
 * "This contract has no name()" is a fact worth storing. "The provider timed
 * out" is not, and storing it as one hides art, artists and mint pages until
 * the entry expires.
 */

// Matched by name: each app can load its own copy of viem, so its classes are
// not the same objects everywhere.
const ANSWERS = new Set([
  "ContractFunctionRevertedError",
  "ContractFunctionZeroDataError",
  "ExecutionRevertedError",
  "AbiDecodingZeroDataError",
  "AbiDecodingDataSizeTooSmallError",
])

/**
 * True when the contract itself answered: it reverted, returned nothing, or
 * returned something this function's type cannot describe. Timeouts, rate
 * limits and refused requests are false.
 */
export function contractDeclined(error: unknown): boolean {
  for (let e = error, depth = 0; e instanceof Error && depth < 10; e = e.cause, depth++) {
    if (ANSWERS.has(e.name)) return true
  }
  return false
}

/**
 * For a cached read: `.catch(ifDeclined(null))` turns "this contract has no
 * such thing" into a value worth keeping and lets every other failure escape
 * the cache.
 */
export const ifDeclined = <T>(value: T) => (error: unknown): T => {
  if (contractDeclined(error)) return value
  throw error
}

/**
 * For `multicall({ allowFailure: true })`: throw if any entry failed because
 * the chain could not be read. What remains is the contract's own answer.
 */
export function assertAnswered(results: readonly ({ status: string; error?: unknown } | undefined)[]): void {
  for (const result of results) {
    if (result?.status === "failure" && !contractDeclined(result.error)) throw result.error
  }
}
