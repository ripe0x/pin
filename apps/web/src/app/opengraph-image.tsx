import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"
import { Logo } from "@/components/Logo"

export const dynamic = "force-static"
export const alt = "PND — Be your own platform"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function OGImage() {
  // next/og needs static fonts. These are Basic Latin subsets of the site's
  // Newsreader files at weight 400 and optical size 72.
  const [regular, italic] = await Promise.all([
    readFile(join(process.cwd(), "public/fonts/newsreader-share.ttf")),
    readFile(join(process.cwd(), "public/fonts/newsreader-share-italic.ttf")),
  ])

  return new ImageResponse(
    <div
      style={{
        ...size,
        display: "flex",
        flexDirection: "column",
        padding: "126px 74px 0 71px",
        backgroundColor: "#f0f0eb",
        color: "#181916",
        fontFamily: "Newsreader",
        fontSize: 178,
        lineHeight: 1,
        whiteSpace: "nowrap",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", letterSpacing: -2 }}>
        Be your
        <div style={{ display: "flex", marginTop: 3, marginRight: 8 }}>
          <Logo width={148} height={48} />
        </div>
      </div>
      <div style={{ display: "flex", marginTop: 20 }}>
        <span style={{ fontStyle: "italic", letterSpacing: -2, marginRight: 48 }}>own</span>
        platform
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Newsreader", data: regular, weight: 400, style: "normal" },
        { name: "Newsreader", data: italic, weight: 400, style: "italic" },
      ],
    },
  )
}
