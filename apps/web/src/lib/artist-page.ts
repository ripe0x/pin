export type PageWork = {
  thumbnailKey?: string
  id: string
  title: string
  img: string
  text: string
  url: string
  visible: boolean
  programUrl?: string
  program?: string
  video?: string
}

export type ArtistPage = {
  address: string
  name: string
  statement: string
  url: string
  items: PageWork[]
}

export const tokenKey = (w: { contract: string; tokenId: string }) =>
  `${w.contract.toLowerCase()}:${w.tokenId}`

export function httpsLink(value: string) {
  if (!/^https:\/\//i.test(value) || /[\s<>"\\]/.test(value) || value.length > 350) return ""
  try {
    const url = new URL(value)
    return url.username || url.password || !url.hostname ? "" : url.href
  } catch {
    return ""
  }
}

export function profileWebsite(record: string | null) {
  const value = record?.trim()
  if (!value) return ""
  if (/^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?:[/?#]|$)/u.test(value))
    return httpsLink("https://" + value)
  return httpsLink(value)
}

export async function loadProgram(work: PageWork) {
  if (!work.programUrl) return work.program
  const result = await fetch(work.programUrl, { signal: AbortSignal.timeout(15000) })
  if (!result.ok) throw Error("Could not load the artwork program.")
  return result.text()
}
