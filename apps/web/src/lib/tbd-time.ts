// Only the isolated Sepolia build can author minute terms. Never reinterpret saved day drafts.
export const rehearsal = process.env.NEXT_PUBLIC_USE_SEPOLIA === "1" &&
  process.env.NEXT_PUBLIC_TBD_REHEARSAL === "1"
export const tickSeconds = rehearsal ? 60 : 86400
export const tickName = rehearsal ? "minute" : "day"
export const graceSeconds = rehearsal ? 300 : 259200
export function durationText(seconds: number) {
  for (const [scale, unit] of [[86400,"day"],[3600,"hour"],[60,"minute"],[1,"second"]] as const) {
    if (seconds && seconds % scale === 0) return seconds / scale + " " + unit + (seconds === scale ? "" : "s")
  }
  return seconds + " seconds"
}
export const period = (value: string) => durationText(Number(value) * tickSeconds)
