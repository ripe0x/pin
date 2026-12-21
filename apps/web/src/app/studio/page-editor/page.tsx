import { redirect } from "next/navigation"

// Preserve bookmarked artist links without opening a wallet prompt.
export default async function FormerEditor({
  searchParams,
}: { searchParams: Promise<{ artist?: string | string[] }> }) {
  const { artist } = await searchParams
  redirect(typeof artist === "string" && /^0x[0-9a-f]{40}$/i.test(artist)
    ? "/artist/" + artist.toLowerCase()
    : "/artists")
}
