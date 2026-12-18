// One sliding window across public wallet and token page loads. Keep Next
// client navigation and prefetch (RSC), actions, APIs, and assets out of it.
// Netlify enforces the limit before SSR. Returning nothing continues routing.
export default function publicPageReads() {}

export const config = {
  pattern: "^/(0x[0-9a-fA-F]{40}/[0-9]+|(artist|catalog)/0x[0-9a-fA-F]{40})/?$",
  method: "GET",
  header: { rsc: false },
  onError: "bypass",
  rateLimit: {
    windowLimit: 36,
    windowSize: 180,
    aggregateBy: ["ip", "domain"],
  },
}
