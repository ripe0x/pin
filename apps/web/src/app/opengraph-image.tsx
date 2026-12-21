import { ImageResponse } from "next/og"
import { Logo } from "@/components/Logo"
import { AuctionWireframe, description, frame, ink, labels, paper } from "@/components/discovery/AuctionWireframe"

export const runtime = "edge"
export const alt = description
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const scale = 1.7
const width = frame.width * scale
const height = frame.height * scale

export default function OGImage() {
  return new ImageResponse(
    <div style={{ ...size, display: "flex", backgroundColor: paper, color: ink }}>
      <div style={{ display: "flex", position: "absolute", left: 64, top: 64 }}>
        <Logo width={180} height={58} />
      </div>
      <div style={{ display: "flex", position: "absolute", left: 244, top: (size.height - height) / 2 }}>
        <AuctionWireframe width={width} height={height} />
        {/* next/og renders text outside SVG. Place it at the same points as the homepage labels. */}
        {labels.map(({ title, x, y }) => (
          <div key={title} style={{
            position: "absolute",
            left: (x - frame.x) * scale,
            top: (y - frame.y) * scale - 30,
            transform: "translateX(-50%)",
            fontSize: 30,
            letterSpacing: "-0.025em",
          }}>
            {title}
          </div>
        ))}
      </div>
    </div>,
    size,
  )
}
