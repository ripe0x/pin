// A program must run only inside a sandbox="allow-scripts" iframe. The
// sandbox isolates its origin. Put the policy before any artist markup.
const policy = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:">`

/** Decode inline HTML only. Never fetch or execute a remote program. */
export function galleryDocument(program: string): string | null {
  if (program.length > 16_000_000) return null
  const match = /^data:text\/html(?:;charset=utf-8|;utf8)?(;base64)?,(.+)$/is.exec(program.trim())
  if (!match) return null
  try {
    const html = match[1]
      ? new TextDecoder("utf-8", { fatal: true }).decode(
          Uint8Array.from(atob(match[2]), (byte) => byte.charCodeAt(0)),
        )
      : decodeURIComponent(match[2])
    if (!html.trim()) return null
    return "<!doctype html>" + policy + html.replace(/^\s*<!doctype html\s*>/i, "")
  } catch {
    return null
  }
}
