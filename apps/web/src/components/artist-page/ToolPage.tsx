import type { ReactNode } from "react"

export function ToolPage({
  children,
  width = "reading",
  as: Tag = "div",
}: {
  children: ReactNode
  width?: "reading" | "report" | "workspace" | "full"
  as?: "div" | "article" | "section"
}) {
  return (
    <Tag className="pnd-tools pnd-tool-page" data-width={width}>
      {children}
    </Tag>
  )
}

export function ToolHeader({
  label,
  title,
  children,
}: {
  label?: ReactNode
  title: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="pnd-tool-head">
      {label && <p className="pnd-tool-label">{label}</p>}
      <h1 className="pnd-tool-title">{title}</h1>
      {children}
    </header>
  )
}

export function SectionHeader({
  title,
  right,
  as: Heading = "h2",
}: {
  title: ReactNode
  right?: ReactNode
  as?: "h2" | "h3"
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
      <Heading className="pnd-tool-heading">{title}</Heading>
      {right && <span className="pnd-tool-label">{right}</span>}
    </div>
  )
}
