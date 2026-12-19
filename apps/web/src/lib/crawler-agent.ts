// Match crawler identities, including user-initiated fetchers. In-app
// browsers can contain names like Discord, Telegram or Preview in their UA.
const CRAWLER_RE =
  /claude-user|chatgpt-user|bot\b|crawler|spider|facebookexternalhit|whatsapp\/|skypeuripreview|embedly/i

export function isCrawlerUserAgent(ua: string | null | undefined): boolean {
  return !!ua && CRAWLER_RE.test(ua)
}
