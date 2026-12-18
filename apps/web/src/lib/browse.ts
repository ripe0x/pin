export const pageSize = 36
export const platforms = [
  ["all", "All platforms"],
  ["foundation", "Foundation"],
  ["manifold", "Manifold"],
  ["mint", "Mint"],
  ["surface", "PND Surface"],
  ["superrare", "SuperRare"],
  ["tl", "Transient Labs"],
  ["other", "Other"],
] as const
export const workSorts = [
  ["preview", "Previews first"],
  ["newest", "Newest mints"],
  ["oldest", "Oldest mints"],
  ["title", "Title A–Z"],
] as const
export const artistSorts = [
  ["az", "Name A–Z"],
  ["za", "Name Z–A"],
  ["recent", "Latest mint"],
] as const

export type Directory = "works" | "artists"
export type BrowseQuery = {
  q: string
  platform: string
  sort: string
  page: number
  view: "wall" | "index"
}
export type Params = Record<string, string | string[] | undefined>

export function parseBrowse(kind: Directory, params: Params): BrowseQuery {
  const sorts = kind === "works" ? workSorts : artistSorts
  const page = typeof params.page === "string" && /^\d+$/.test(params.page) ? Number(params.page) : 1
  return {
    q: typeof params.q === "string" ? params.q.replaceAll("\0", "").trim().slice(0, 128) : "",
    platform: platforms.find(([id]) => id === params.platform)?.[0] ?? "all",
    sort: sorts.find(([id]) => id === params.sort)?.[0] ?? sorts[0][0],
    page: page > 0 && Number.isSafeInteger(page * pageSize) ? page : 1,
    view: kind === "works" && params.view === "index" ? "index" : "wall",
  }
}

export function browseHref(kind: Directory, query: BrowseQuery) {
  const params = new URLSearchParams()
  if (query.q) params.set("q", query.q)
  if (query.platform !== "all") params.set("platform", query.platform)
  if (query.sort !== (kind === "works" ? workSorts : artistSorts)[0][0]) params.set("sort", query.sort)
  if (kind === "works" && query.view === "index") params.set("view", "index")
  if (query.page !== 1) params.set("page", String(query.page))
  return "/" + kind + (params.size ? "?" + params : "")
}
