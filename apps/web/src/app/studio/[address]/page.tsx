import Link from "next/link"
import { notFound } from "next/navigation"
import { WorkDependencies } from "@/components/dependency/WorkDependencies"
import { Artwork } from "@/components/media/Artwork"
import { WorkActions } from "@/components/studio/StudioAccess"
import { getCachedTokenRefs } from "@/lib/artist-cache"
import { sql } from "@/lib/db"
import { getDisplayMedia } from "@/lib/display-media"
import { shortAddress } from "@/lib/collection"
import { SOURCE_GROUPS, sourceGroup, sourcesFor, type SourceGroup } from "@/lib/work-sources"
import { studioToolHref } from "@/lib/studio-tools"

type Query = Record<string, string | string[] | undefined>
type Metadata = {
  contract: string
  token_id: string
  name: string | null
  metadata: string | null
  image: string | null
  animation: string | null
}
const pageSize = 24
const value = (input: Query[string]) => typeof input === "string" ? input.trim() : ""

export default async function MyWork({ params, searchParams }: {
  params: Promise<{ address: string }>
  searchParams: Promise<Query>
}) {
  const { address } = await params
  // The parent layout resolves ENS and redirects to a canonical address.
  if (!/^0x[0-9a-f]{40}$/i.test(address)) return null
  const base = studioToolHref(address)
  const refs = sql && await getCachedTokenRefs(address).catch(() => null)
  if (!sql || !refs) return <p>Work index unavailable. <a className="underline" href={base}>Try again</a></p>
  const query = await searchParams
  const contract = value(query.contract).toLowerCase()
  const q = value(query.q).slice(0, 128)
  const source = value(query.source).slice(0, 256)
  if (contract && !/^0x[0-9a-f]{40}$/.test(contract)) notFound()

  // Bound the payload even when the artist has thousands of inline programs.
  // Fetch full display media only for the visible page.
  const rows = refs.length ? await sql<Metadata[]>`
    SELECT contract, token_id, left(name, 256) AS name, left(raw_uri, 512) AS metadata,
      left(image_url, 512) AS image, left(animation_url, 512) AS animation
    FROM token_metadata
    WHERE (contract, token_id) IN (
      SELECT * FROM unnest(${refs.map(r => r.contract.toLowerCase())}::text[], ${refs.map(r => r.tokenId)}::text[])
    )
  `.catch(() => null) : []
  const metadata = new Map(rows?.map(row => [row.contract + ":" + row.token_id, row]))
  const sources = new Map<SourceGroup, number>()
  const works = refs.flatMap(ref => {
    if (contract && ref.contract.toLowerCase() !== contract) return []
    const id = ref.contract.toLowerCase() + ":" + ref.tokenId
    const record = metadata.get(id)
    const title = record?.name || ref.collectionName || "Token #" + ref.tokenId
    const files = sourcesFor(record)
    const locations = new Set(files.map(f => sourceGroup(f.source)))
    for (const host of locations) sources.set(host, (sources.get(host) ?? 0) + 1)
    if (source && !locations.has(source as SourceGroup)) return []
    if (q && !title.toLowerCase().includes(q.toLowerCase()) && ref.tokenId !== q.replace(/^#/, "") &&
      !ref.contract.toLowerCase().includes(q.toLowerCase())) return []
    return [{ ...ref, id, files, title }]
  })
  const pages = Math.ceil(works.length / pageSize)
  const page = Math.max(1, Math.min(pages, Math.floor(Number(value(query.page))) || 1))
  const visible = works.slice((page - 1) * pageSize, page * pageSize)
  const media = await getDisplayMedia(visible)
  const href = (n: number) => base + "?" + new URLSearchParams({ q, source, contract, page: String(n) })
  const foundation = refs.some(r => r.platform === "fnd-shared" || r.platform === "fnd-collection")

  return (
    <section className="pnd-tool-section space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="pnd-tool-heading">{works.length.toLocaleString("en-US")} {works.length === 1 ? "work" : "works"}</h2>
        <div className="flex flex-wrap gap-5 underline">
          <WorkActions address={address} />
          {foundation && <Link prefetch={false} href={studioToolHref(address, "preserve")}>Preserve Foundation files →</Link>}
        </div>
      </div>
      {refs.length === 0 ? <p>No work indexed for this address.</p> : (
        <>
          <details>
            <summary className="cursor-pointer">Contracts{contract && " · " + shortAddress(contract)}</summary>
            <WorkDependencies address={address} refs={refs} />
          </details>
          {!rows && <p role="status">File locations and titles could not load. <a href={base} className="underline">Try again</a></p>}
          <form key={JSON.stringify([contract, source, q])} action={base} className="flex flex-wrap items-center gap-3">
            {contract && <input type="hidden" name="contract" value={contract} />}
            <input className="pnd-tool-field flex-1 basis-60" name="q" type="search" maxLength={128}
              aria-label="Search work" placeholder="Title, token ID or contract" defaultValue={q} />
            <select className="pnd-tool-field max-w-full" name="source" aria-label="Where files are stored" defaultValue={source}>
              <option value="">Files stored anywhere</option>
              {SOURCE_GROUPS.filter(name => sources.has(name)).map(name =>
                <option key={name} value={name}>{name} ({sources.get(name)!.toLocaleString("en-US")})</option>)}
            </select>
            <button type="submit" className="pnd-tool-action">Find</button>
            {(q || source || contract) && <Link className="underline" href={base}>Clear filters</Link>}
          </form>
          {!works.length && <p>No matching work.</p>}
          <ul className="grid grid-cols-2 gap-x-5 gap-y-9 md:grid-cols-3 lg:grid-cols-4">
            {visible.map(work => (
              <li key={work.id} className="min-w-0">
                <Link href={`/${work.contract}/${work.tokenId}`} prefetch={false} className="group">
                  <div className="aspect-square bg-gray-100">
                    <Artwork media={media.get(work.id) ?? {kind: "none"}} alt="" className="w-full h-full object-contain" />
                  </div>
                  <h3 className="mt-3 font-medium group-hover:underline">{work.title}</h3>
                </Link>
                {source && <details className="mt-1 text-sm text-gray-600">
                  <summary className="cursor-pointer py-1">File sources</summary>
                  <dl className="my-2">
                    {work.files.map(({label, source}) => (
                      <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd>{source}</dd></div>
                    ))}
                  </dl>
                  <Link href={base + "?contract=" + work.contract} prefetch={false} className="underline">
                    Contract {shortAddress(work.contract)}
                  </Link>
                </details>}
              </li>
            ))}
          </ul>
          {pages > 1 && <nav className="flex justify-center gap-5" aria-label="Work pages">
            {page > 1 && <Link prefetch={false} href={href(page - 1)}>← Previous</Link>}
            <span>{page} of {pages}</span>
            {page < pages && <Link prefetch={false} href={href(page + 1)}>Next →</Link>}
          </nav>}
        </>
      )}
    </section>
  )
}
