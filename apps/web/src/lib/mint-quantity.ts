/** What a typed quantity means for the mint button and the total. */
export function mintQuantity(amount: number, remaining: bigint | null, price: bigint) {
  const whole = Number.isInteger(amount) && amount >= 1
  const overBy = whole && remaining !== null && BigInt(amount) > remaining
  const valid = whole && !overBy
  return {
    valid,
    /** Null when there is no amount to charge for. */
    total: valid ? price * BigInt(amount) : null,
    message: overBy ? `Only ${remaining} left.` : whole ? null : "Enter a whole number, 1 or more.",
  }
}
