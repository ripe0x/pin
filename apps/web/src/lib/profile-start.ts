// Non-production measurement. Keep only aggregate CPU samples by module.
import { Session } from "node:inspector/promises"

let traced = false
export async function profileStart() {
  if (traced) return
  traced = true
  const session = new Session()
  session.connect()
  await session.post("Profiler.enable")
  await session.post("Profiler.setSamplingInterval", { interval: 4000 })
  await session.post("Profiler.start")
  return async () => {
    const { profile } = await session.post("Profiler.stop")
    session.disconnect()
    const hits = new Map<string, number>()
    const parent = new Map<number, number>()
    const nodes = new Map(profile.nodes.map(n => [n.id, n]))
    for (const n of profile.nodes) for (const child of n.children ?? []) parent.set(child, n.id)
    const counts = new Map<string, number>()
    for (const n of profile.nodes) {
      if (!n.hitCount) continue
      const path: string[] = []
      let frame: number | undefined = n.id
      while (frame) {
        const f = nodes.get(frame)?.callFrame
        const key = f?.url.split("/").pop()?.replace(/[^a-zA-Z0-9._-]/g, "").slice(-32) || "native"
        const name = f?.functionName.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 20) || "_"
        const label = key + ":" + name
        if (!path.length) hits.set(label, (hits.get(label) || 0) + n.hitCount)
        if (!path.includes(key)) counts.set(key, (counts.get(key) || 0) + n.hitCount)
        path.push(key)
        frame = parent.get(frame)
      }
    }
    const top = (m: Map<string, number>) => [...m].sort((a,b) => b[1] - a[1]).slice(0,14).map(p=>p.join("=")).join(" ")
    console.info("[pg-start] CPU", top(hits), "stack", top(counts))
  }
}
