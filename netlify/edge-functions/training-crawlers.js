// Keep robots.txt readable. User-directed retrieval and search use separate agents.
export default function trainingCrawlers() {
  return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } })
}

export const config = {
  path: "/*",
  excludedPath: "/robots.txt",
  method: ["GET", "HEAD"],
  header: { "user-agent": "\\b(ClaudeBot|GPTBot)\\b" },
}
