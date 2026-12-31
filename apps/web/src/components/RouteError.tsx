"use client"

import { useEffect } from "react"

export type RouteErrorProps = { error: Error & { digest?: string }; reset: () => void }

export function RouteError({ error, reset, title }: RouteErrorProps & { title: string }) {
  useEffect(() => {
    console.error(title, error)
  }, [error, title])

  return (
    <div className="mx-auto max-w-md px-6 py-12 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex items-center justify-center rounded border border-fg px-4 py-2 text-sm font-medium text-fg transition-colors hover:bg-fg hover:text-bg"
      >
        Try again
      </button>
    </div>
  )
}
