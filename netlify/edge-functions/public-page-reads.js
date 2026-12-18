import { isCrawlerUserAgent } from "../../apps/web/src/lib/crawler-agent.ts"

// Rewrite only public crawler documents. A separate CDN key keeps their
// metadata-only response out of browser, wallet and live auction requests.
export default function publicPageReads(request) {
  if (!isCrawlerUserAgent(request.headers.get("user-agent"))) return
  const { pathname } = new URL(request.url)
  return new URL("/share/record" + pathname.toLowerCase().replace(/\/$/, ""), request.url)
}

export const config = {
  pattern: "^/(0x[0-9a-fA-F]{40}/[0-9]+|(artist|catalog)/0x[0-9a-fA-F]{40})/?$",
  method: ["GET", "HEAD"],
  header: { rsc: false },
  onError: "bypass",
  rateLimit: {
    windowLimit: 36,
    windowSize: 180,
    aggregateBy: ["ip", "domain"],
  },
}
