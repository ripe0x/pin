// Keep robots.txt readable. User-directed retrieval and search use separate agents.
export default function trainingCrawlers(request) {
  // Netlify's method filter rejects HEAD. Match the agent at the edge
  // and leave non-document methods alone.
  if (request.method !== "GET" && request.method !== "HEAD") return
  // An internal URL rewrite can run the handler again without applying the
  // route's header filter. Recheck before denying a social or search request.
  if (!trainingAgent.test(request.headers.get("user-agent") ?? "")) return
  return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } })
}

export const config = {
  path: "/*",
  excludedPath: "/robots.txt",
  header: { "user-agent": "\\b(ClaudeBot|GPTBot)\\b" },
}

const trainingAgent = new RegExp(config.header["user-agent"])
