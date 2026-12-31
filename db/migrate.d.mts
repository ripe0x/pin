import type postgres from "postgres"

export function migrate(
  driver: typeof postgres,
  url: string,
  options?: { dir?: string; log?: (line: string) => void; pauseMs?: number },
): Promise<string[]>
