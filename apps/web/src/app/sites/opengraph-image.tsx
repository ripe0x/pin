import { ImageResponse } from "next/og"
import { SITE_TITLE } from "@pin/shared"

export const runtime = "nodejs"
export const alt = "Choose where to host your auctions"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#f9f9f6",
          color: "#181916",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 14,
            fontFamily: "monospace",
            textTransform: "uppercase",
            letterSpacing: 1.5,
            color: "#666666",
            display: "flex",
          }}
        >
          {SITE_TITLE} · Sites
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              fontSize: 88,
              fontWeight: 600,
              letterSpacing: -3,
              lineHeight: 1.05,
              display: "flex",
            }}
          >
            Choose where to host
            <br />
            your auctions
          </div>
          <div
            style={{
              fontFamily: "system-ui, sans-serif",
              fontSize: 32,
              fontWeight: 500,
              color: "#374151",
              display: "flex",
              flexDirection: "column",
              gap: 2,
              lineHeight: 1.3,
            }}
          >
            <span>Host on PND or run your own site.</span>
            <span>Both use your auction contract.</span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  )
}
