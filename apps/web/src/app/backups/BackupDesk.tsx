"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { saveDownload } from "@/lib/gallery-export"
import { addOriginals, backupZip, checksum, type Original } from "./archive"
import styles from "./backups.module.css"

export function BackupDesk({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const originals = useRef<HTMLInputElement>(null)
  const copy = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<Original[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [title, setTitle] = useState("")
  const [artist, setArtist] = useState("")
  const [playbackNotes, setPlaybackNotes] = useState("")
  const [preview, setPreview] = useState("")
  const image = files.find(({ file }) => /^image\/(png|jpeg|webp|gif|avif)$/.test(file.type))?.file

  useEffect(() => {
    if (!image) {
      setPreview("")
      return
    }
    const url = URL.createObjectURL(image)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setStatus("")
    try {
      await action()
    } catch (err) {
      setStatus(err instanceof Error && !(err instanceof DOMException) && !(err instanceof TypeError)
        ? err.message
        : "Could not read a file. Select a local copy and try again.")
    } finally {
      setBusy(false)
    }
  }

  function add(list: FileList | null) {
    if (busy || !list?.length) return
    const incoming = Array.from(list)
    if (!dialog.current?.open) dialog.current?.showModal()
    void run(async () => setFiles(await addOriginals(files, incoming)))
  }

  function check(file?: File) {
    if (!file) return
    void run(async () => {
      const sha = await checksum(file)
      const match = files.find(item => item.sha256 === sha)
      setStatus(match
        ? `${file.name} matches ${match.file.name}. Check playback separately.`
        : `${file.name} does not match any selected file.`)
    })
  }

  function download() {
    void run(async () => {
      saveDownload("artwork-backup.zip", await backupZip(files, { title, artist, playbackNotes }))
      setStatus("Open check.html in the unzipped folder to check another copy.")
    })
  }

  const drop = {
    onDragOver: (event: React.DragEvent) => event.preventDefault(),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      add(event.dataTransfer.files)
    },
  }

  return (
    <div className={styles.desk}>
      <div className={styles.intro}>
        <h1>Back up<br /><i>your artwork</i></h1>
        <p>Download a ZIP with your files, source code and playback instructions. Check a second copy against the originals.</p>
        <button className={styles.primary} onClick={() => dialog.current?.showModal()}>
          {files.length ? "Continue backup" : "Select files to back up"} <span aria-hidden="true">↓</span>
        </button>
        <small>Files stay on this device.</small>
        <Link className={styles.row} href="/preserve">Find Foundation files <span aria-hidden="true">→</span></Link>
        <Link className={styles.row} href="/studio/files">View file and hosting details <span aria-hidden="true">→</span></Link>
        <Link className={styles.row} href="/studio/page-editor">Edit a standalone gallery <span aria-hidden="true">→</span></Link>
      </div>
      <figure>
        {preview && image ? (
          <>
            <div className={styles.image}><img src={preview} alt={image.name} /></div>
            <figcaption>{title || image.name}</figcaption>
          </>
        ) : children || (
          <button className={styles.empty} {...drop} onClick={() => originals.current?.click()} disabled={busy}>
            <span aria-hidden="true">+</span> Drop files here or select files
          </button>
        )}
      </figure>
      <dialog ref={dialog} aria-labelledby="backup-title" className={styles.drawer}>
        <header>
          <span>Backups</span>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <h2 id="backup-title">Create a backup</h2>
        <p>Add files you have permission to keep. Leave out passwords and private keys. ZIP folders first.</p>
        <button className={styles.drop} onClick={() => originals.current?.click()} disabled={busy} {...drop}>
          <span aria-hidden="true">+</span> Select files or drop here
        </button>
        <input id="originals" type="file" hidden ref={originals} multiple onChange={event => {
          add(event.target.files)
          event.target.value = ""
        }} />
        <small>Up to 200 files · 80 MB total</small>
        <ul>
          {files.map(({ file, sha256 }, i) => (
            <li key={i} className={styles.row}>
              <span>{file.name}<small title={sha256}>SHA-256 &nbsp; {sha256.slice(0, 16)}…</small></span>
              <button aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => {
                setFiles(files.filter((_, j) => j !== i))
                setStatus("")
              }}>×</button>
            </li>
          ))}
        </ul>
        <label>Work title
          <input maxLength={180} placeholder="Untitled" value={title} onChange={e => setTitle(e.target.value)} />
        </label>
        <label>Artist or studio
          <input maxLength={180} value={artist} onChange={e => setArtist(e.target.value)} />
        </label>
        <label>Playback instructions
          <textarea rows={3} maxLength={4000} placeholder="Start file, required software, motion, sound…" value={playbackNotes} onChange={e => setPlaybackNotes(e.target.value)} />
        </label>
        <input id="copy" type="file" hidden ref={copy} onChange={event => {
          check(event.target.files?.[0])
          event.target.value = ""
        }} />
        <button className={styles.row} onClick={() => copy.current?.click()} disabled={busy || !files.length}>
          Compare a second copy <span aria-hidden="true">→</span>
        </button>
        <div role="status">{busy ? "Reading files…" : status}</div>
        <button className={styles.primary} disabled={busy || !files.length} onClick={download}>
          Download backup ZIP <span aria-hidden="true">↓</span>
        </button>
        <small>The ZIP includes your files, notes, SHA-256 checksums and an offline file checker.</small>
      </dialog>
    </div>
  )
}
