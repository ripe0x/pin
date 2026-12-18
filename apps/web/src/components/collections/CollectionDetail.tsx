import type { ReactNode } from "react"

export function CollectionDetail({
  artwork,
  children,
  grid = false,
}: {
  artwork: ReactNode
  children: ReactNode
  grid?: boolean
}) {
  return (
    <div className="pnd-tools grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] min-h-[calc(100svh-var(--head))]">
      <div className={grid
        ? "bg-gray-100 p-[var(--pad)]"
        : "lg:sticky lg:top-0 lg:h-[calc(100svh-var(--head))] flex items-center justify-center bg-gray-100 p-[var(--pad)]"
      }>
        {artwork}
      </div>
      <aside className="min-w-0 lg:border-l border-gray-200 px-[var(--pad)] py-[var(--block)] space-y-6 [overflow-wrap:anywhere]">
        {children}
      </aside>
    </div>
  )
}
