import { SITE_TITLE } from "@pin/shared"

type Preview = {
  url: string
  type: string
  title: string
  description: string
  images?: { url: string; alt: string; width?: number; height?: number; type?: string }[]
}

function html(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
}

export function previewDocument({ url, type, title, description, images }: Preview, empty = false) {
  const image = images?.[0]
  const tags = {
    description,
    ...(empty && { robots: "noindex, nofollow" }),
    "og:type": type, "og:title": title, "og:description": description,
    "og:url": url, "og:site_name": SITE_TITLE,
    "twitter:card": image ? "summary_large_image" : "summary",
    "twitter:title": title, "twitter:description": description,
    ...(image && {
      "og:image": image.url, "og:image:alt": image.alt,
      "og:image:type": image.type, "og:image:width": image.width, "og:image:height": image.height,
      "twitter:image": image.url, "twitter:image:alt": image.alt,
    }),
  }
  const meta = Object.entries(tags).map(([key, value]) => value == null ? "" :
    `<meta ${key.startsWith("og:") ? "property" : "name"}="${key}" content="${html(String(value))}">`).join("\n")
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${html(title)}</title><link rel="canonical" href="${html(url)}">
${meta}</head><body><h1>${html(title)}</h1><p>${html(description)}</p>
<a href="${html(url)}">View on PND</a></body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": "public, durable, max-age=300",
    },
  })
}
