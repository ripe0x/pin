import { isAddress, maxUint256, zeroAddress } from "viem"
import { parseEthAmount } from "@/lib/parseEthAmount"

export function publicAddress(value: string) {
  return isAddress(value) && value.toLowerCase() !== zeroAddress
}

export function eth(raw: string) {
  if (!/\d/.test(raw) || raw.length > 100) return null
  const parsed = parseEthAmount(raw)
  return parsed.ok && parsed.wei <= maxUint256 ? parsed : null
}
