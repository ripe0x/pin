import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"
import { Logo } from "@/components/Logo"

export const dynamic = "force-static"
export const alt = "PND — Be your own platform"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function OGImage() {
  // Static Basic Latin subset of Hanken Grotesk at weight 450, used only at build time.
  const font = await readFile(join(process.cwd(), "public/fonts/hanken-grotesk/latin-450.ttf"))

  return new ImageResponse(
    <div
      style={{
        ...size,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        paddingTop: 86,
        backgroundColor: "#f0f0eb",
        color: "#181916",
        fontFamily: "Hanken Grotesk",
        fontSize: 170,
        letterSpacing: "-0.028em",
        lineHeight: 1.03,
      }}
    >
      <Logo width={140} height={45} />
      <div style={{ marginTop: 46 }}>Be your own</div>
      <div>platform</div>
    </div>,
    { ...size, fonts: [{ name: "Hanken Grotesk", data: font }] },
  )
}
