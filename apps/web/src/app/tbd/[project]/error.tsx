"use client"

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section style={{padding: "var(--pad)"}}><p>Couldn’t load this campaign from Sepolia.</p>
    <button onClick={reset}>Try again</button></section>
}
