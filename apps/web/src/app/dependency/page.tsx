import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { DependencyScanForm } from "@/components/dependency/DependencyScanForm"

export const metadata = { title: "Find work" }

export default function DependencyHomePage() {
  return (
    <ToolPage>
      <ToolHeader title="Find work">
        <p>Look up an artist’s indexed works, contracts and files in Studio.</p>
      </ToolHeader>
      <DependencyScanForm />
    </ToolPage>
  )
}
