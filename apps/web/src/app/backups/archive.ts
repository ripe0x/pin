export const sizeLimit = 80_000_000

export type Original = { file: File; sha256: string }
export type Notes = { title: string; artist: string; playbackNotes: string }

export async function checksum(file: Blob): Promise<string> {
  if (file.size > sizeLimit) throw new Error("Select a file smaller than 80 MB.")
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")
}

export async function addOriginals(current: Original[], files: File[]) {
  const all = [...current.map(item => item.file), ...files]
  if (all.length > 200 || all.reduce((n, f) => n + f.size, 0) > sizeLimit) {
    throw new Error("Select up to 200 files and 80 MB total.")
  }
  if (files.some(f => /^\.env|\.pem$|\.key$|\.p(?:12|fx)$|^id_(rsa|ed25519)$/i.test(f.name))) {
    throw new Error("Remove private keys and configuration files.")
  }
  const result = [...current]
  for (const file of files) result.push({ file, sha256: await checksum(file) })
  return result
}

function filename(name: string) {
  return name.normalize("NFC")
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "_").slice(0, 128).replace(/[ .]+$/, "") || "file"
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

// Store without compression. User files stay as Blob parts while we read
// one file at a time for the mandatory ZIP CRC-32.
async function zip(files: { path: string; file: Blob }[]) {
  const local: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0, size = 0
  for (const { path, file } of files) {
    const name = new TextEncoder().encode(path)
    let crc = -1
    for (const byte of new Uint8Array(await file.arrayBuffer())) {
      crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
    }
    const header = (central: boolean) => {
      const record = new DataView(new ArrayBuffer(central ? 46 : 30))
      const base = central ? 6 : 4
      record.setUint32(0, central ? 0x02014b50 : 0x04034b50, true)
      if (central) {
        record.setUint16(4, 20, true)
        record.setUint32(42, offset, true)
      }
      record.setUint16(base, 20, true)
      record.setUint16(base + 2, 0x800, true) // UTF-8 file names
      record.setUint16(base + 8, 33, true) // Earliest valid DOS date
      record.setUint32(base + 10, ~crc, true)
      record.setUint32(base + 14, file.size, true)
      record.setUint32(base + 18, file.size, true)
      record.setUint16(base + 22, name.length, true)
      return record.buffer
    }
    local.push(header(false), name, file)
    directory.push(header(true), name)
    offset += 30 + name.length + file.size
    size += 46 + name.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...local, ...directory, end.buffer], { type: "application/zip" })
}

export function backupZip(originals: Original[], notes: Notes) {
  if (!originals.length) throw new Error("Select files to back up.")
  const entries = originals.map(({ file, sha256 }, i) => ({
    path: `files/${String(i + 1).padStart(3, "0")}-${filename(file.name)}`,
    name: file.name,
    bytes: file.size,
    sha256,
  }))
  const manifest = JSON.stringify({
    ...notes, date: new Date().toISOString(), playback: "unchecked", entries,
  }, null, 2)
  // Inert JSON plus textContent preserves filenames and notes as plain text.
  const checker = `<!doctype html><html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Check your backup</title><style>
body{margin:9vh auto;width:min(88%,680px);background:#f9f9f6;color:#181916;font:17px/1.5 system-ui;overflow-wrap:anywhere}
h1,h2{font:400 2.6em/1.1 Georgia,serif;letter-spacing:-.04em}h2{font-size:1.8em}input{max-width:100%;font:inherit}p{white-space:pre-line}
</style>
<h1></h1><p id="artist"></p><p id="notes"></p><h2>Check a copy</h2>
<p>Select files to compare their SHA-256 checksums. Open the work separately to test playback.</p>
<input aria-label="Select files" type="file" multiple><ol aria-live="polite"></ol>
<script type="application/json" id="manifest">${manifest.replaceAll("<", "\\u003c")}</script>
<script>
const m = JSON.parse(document.querySelector("#manifest").textContent)
document.querySelector("h1").textContent = m.title || "Artwork backup"
document.querySelector("#artist").textContent = m.artist
document.querySelector("#notes").textContent = m.playbackNotes
document.querySelector("input").onchange = async event => {
  const list = document.querySelector("ol")
  const input = event.target
  const files = [...input.files]
  input.disabled = true
  list.replaceChildren()
  for (const file of files) {
    const item = document.createElement("li")
    list.append(item)
    try {
      if (file.size > ${sizeLimit}) throw Error()
      const sha = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
      const hash = Array.from(new Uint8Array(sha), b => b.toString(16).padStart(2, "0")).join("")
      const found = m.entries.find(entry => entry.sha256 === hash)
      item.textContent = file.name + (found ? " matches " + found.path : " has no match.")
    } catch { item.textContent = "Could not check " + file.name }
  }
  input.value = ""
  input.disabled = false
}
</script></html>`
  return zip([
    ...originals.map(({ file }, i) => ({ path: entries[i].path, file })),
    { path: "manifest.json", file: new Blob([manifest + "\n"]) },
    { path: "check.html", file: new Blob([checker]) },
  ])
}
