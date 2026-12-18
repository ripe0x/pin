import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import type { Metadata } from "next"
import { DependencyScanForm } from "@/components/dependency/DependencyScanForm"
import { InitialFieldNote } from "@/components/dependency/InitialFieldNote"

export const metadata: Metadata = {
  title: "Artist dependency report",
  description:
    "Enter an artist wallet to see where the work lives, which contracts it sits on, and which systems around it may need a closer look.",
}

export default function DependencyHomePage() {
  return (
    <ToolPage>
      <ToolHeader label="Artist systems report" title="Artist dependency report">
        <p>
          Enter an artist wallet to see where the work lives, which contracts
          it sits on, and which systems around it may need a closer look.
        </p>
      </ToolHeader>

      <DependencyScanForm />

      <InitialFieldNote />
    </ToolPage>
  )
}
