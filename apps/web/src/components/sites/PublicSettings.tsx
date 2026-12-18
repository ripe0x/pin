"use client"

import { useState, type FormEvent } from "react"
import { isAddress, zeroAddress } from "viem"
import { httpsLink } from "@/lib/artist-page"
import { downloadBlob } from "@/lib/homage/art"

export function PublicSettings({ artistAddress }: { artistAddress?: string }) {
  const [error, setError] = useState("")

  function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const address = String(form.get("address") ?? "").trim()
    const name = String(form.get("name") ?? "").trim()
    const site = String(form.get("site") ?? "").trim()
    if (!isAddress(address) || address.toLowerCase() === zeroAddress) {
      setError("Enter the public Ethereum address that owns your auction house.")
      return
    }
    const url = httpsLink(site)
    if (site && (!url || url !== `${new URL(url).origin}/`)) {
      setError("Enter your HTTPS domain without a page path, query or fragment.")
      return
    }
    const settings = {
      NEXT_PUBLIC_ARTIST_ADDRESS: address.toLowerCase(),
      ...(name && { NEXT_PUBLIC_ARTIST_NAME: name }),
      ...(url && { NEXT_PUBLIC_SITE_URL: new URL(url).origin }),
    }
    setError("")
    downloadBlob(new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" }), "public-settings.json")
  }

  const fieldStyle = "mt-1 block w-full rounded border border-current/20 bg-transparent px-3 py-2.5 font-normal text-base focus:border-current"

  return (
    <form onSubmit={download} onChange={() => setError("")} className="space-y-4">
      <div>
        <h3 className="font-semibold">Public settings</h3>
        <p>Download these values and copy them into your host’s environment variables. The template doesn’t read the JSON file.</p>
      </div>
      <label className="block font-medium">
        Public wallet address
        <input className={fieldStyle} name="address" placeholder="0x…" defaultValue={artistAddress}
          required autoComplete="off" spellCheck={false} autoCapitalize="off" />
      </label>
      <label className="block font-medium">
        Artist name (optional)
        <input className={fieldStyle} name="name" maxLength={54} autoComplete="off" />
      </label>
      <label className="block font-medium">
        Site address (optional)
        <input className={fieldStyle} name="site" type="url" placeholder="https://yourdomain.com"
          maxLength={350} autoComplete="off" spellCheck={false} autoCapitalize="off" />
      </label>
      {error && <div role="alert" className="text-red-700">{error}</div>}
      <button className="cursor-pointer font-medium underline underline-offset-4" type="submit">
        Download public settings ↓
      </button>
    </form>
  )
}
