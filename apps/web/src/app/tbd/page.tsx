import { tokenPreview } from "@/components/tbd/token-preview"
import { TbdLanding } from "@/components/tbd/TbdLanding"
import glyphs from "@/components/tbd/token-glyphs.js"

export const metadata = { title: "TBD" }

// Subset the edition's outlines on the server. Each run has a 1 × 1 ink box.
// The only paths needed for the entire film are three letters in three faces.
function Letterpress() {
  const faces = [
    { name: "sans", height: 1409, left: [23, 137, 137], offset: [0, 1294, 2635], width: 3891 },
    { name: "roman", height: 1341, left: [37, 59, 59], offset: [0, 1258, 2551], width: 3889 },
    { name: "italic", height: 1341, left: [134, 19, -23], offset: [0, 1040, 2220], width: 3691 },
  ]
  return <defs>
    <metadata>{glyphs.license}</metadata>
    {faces.map(({ name, height, left, offset, width }, face) =>
      <g key={name} id={`tbd-${name}`} transform={`translate(0 1) scale(${1 / width} ${-1 / height})`}>
        {["T", "B", "D"].map((char, i) =>
          <path key={char} id={`tbd-${name}-${char}`} transform={`translate(${offset[i] - left[i]})`}
            d={glyphs[256 * (face + 1) + char.charCodeAt(0) as keyof typeof glyphs][1] as string} />)}
      </g>)}
    {[1206, 1249, 1256].map((width, i) =>
      <g key={i} id={`tbd-${"TBD"[i]}`} transform={`translate(0 1) scale(${1 / width} ${-1 / 1409})`}>
        <use href={`#tbd-sans-${"TBD"[i]}`} x={-faces[0].offset[i]} />
      </g>)}
  </defs>
}

function Editions() {
  const examples = [
    ["Intervals", "ripe", "3", 0],
    ["Soft Focus", "luca.eth", "7", 7],
    ["The Shape of an Absence", "northwindow", "9", 6],
  ] as const
  return <>{examples.map(([title, artist, id, seed]) =>
    <img key={title} width={400} height={520} loading="lazy" alt={title + " by " + artist + ", #" + id}
      src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(tokenPreview(title, artist, id, seed))} />
  )}</>
}

export default function Page() {
  return <TbdLanding editions={<Editions />}><Letterpress /></TbdLanding>
}
