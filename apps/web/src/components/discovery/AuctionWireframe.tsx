import type { ReactNode } from "react"

export const paper = "#f0f0eb"
export const ink = "#222624"
export const description = "Your site and PND both accept bids on the same auction through a contract you own on Ethereum."
export const frame = { x: -8, y: -18, width: 498, height: 338 }

// Both paths run from a site's bid mark to the same cell in the contract.
export const sites = [
  { title: "Your site", origin: "8 122", x: 56, y: 66, route: "M187 130V187L253 166V240" },
  { title: "PND", origin: "227 53", x: 423, y: 119, route: "M327 86V143L253 166V240" },
]

export const labels = [...sites, { title: "Your auction contract", x: 375, y: 284 }]

// ImageResponse needs native SVG elements throughout the tree.
function website({ origin }: (typeof sites)[number], index: number) {
  const mirrored = index === 1
  return (
    <g key={origin} transform={`matrix(.76 -.24 .56 .43 ${origin})`}>
      <rect width="213" height="135" fill={paper} />
      <path d="M0 16H213M8 8h4m5 0h4m5 0h4M40 8H201" strokeWidth="1" />
      <path transform={`translate(${mirrored ? 113 : 17} 34)`} fill={ink} stroke="none"
        d="M0 0h20v20L10 10H0zM21 0h20L21 20zM42 0h20v10H52v10H42zM63 0h20v20H73V10H63z
           M0 21h10v10H0zM21 21h10v10H21zM31 31h10v10H31zM42 21h20L42 41zM63 21h20L73 31l10 10H63z
           M0 42h10v10h10v10H0zM21 42h20v20zM42 42h10v10h10v10H42zM73 42h10v10H73z
           M0 63h20L0 83zM21 63h20L31 73l10 10H21zM52 63h10v10H52zM63 63h20v20z" />
      <g transform={`translate(${mirrored ? 15 : 120} 31)`}>
        <path d="M0 0h76M0 10h64M0 28h76M0 38h72M0 48h50" strokeWidth="1.3" />
        <rect y="65" width="76" height="21" fill={ink} stroke="none" />
      </g>
    </g>
  )
}

function contract() {
  return (
    <g transform="matrix(.76 -.24 .56 .43 85 253)">
      <rect width="314" height="111" />
      <g transform="translate(9 11)" strokeWidth="1">
        {Array.from({ length: 40 }, (_, i) => (
          <rect key={i} x={(i % 10) * 30} y={Math.floor(i / 10) * 23} width="26" height="19"
            fill={[2, 17, 23, 25, 38].includes(i) ? ink : "none"}
            stroke={i === 25 ? "none" : ink} />
        ))}
      </g>
    </g>
  )
}

type WireframeProps = {
  width?: number
  height?: number
  children?: ReactNode
}

export function AuctionWireframe({ width, height, children }: WireframeProps) {
  return (
    <svg width={width} height={height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
      role="img" aria-label={description} fill="none" stroke={ink} strokeWidth="1.7">
      {contract()}
      <path stroke="#75786e" strokeWidth="1.2" strokeDasharray="3 5" d="M41 133v65l234-74V62M135 113V282M355 74V207" />
      <path strokeWidth="2.3" strokeDasharray="6 4" d="M187 130V187L253 166 327 143V86M253 166V240" />
      <path strokeWidth=".7" opacity=".65" d="M56 107V76M423 73V96M375 229V260" />
      {sites.map(website)}
      {children}
    </svg>
  )
}
