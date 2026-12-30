"use client"

import { useContext } from "react"
import { StudioArtist } from "@/components/studio/StudioAccess"
import { ProjectEditor } from "@/components/tbd/ProjectEditor"

export default function DraftPage() {
  const artist = useContext(StudioArtist)
  return artist ? <ProjectEditor key={artist.address} {...artist} /> : null
}
