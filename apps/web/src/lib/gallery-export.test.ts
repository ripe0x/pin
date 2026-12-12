import assert from "node:assert/strict"
import { test } from "node:test"
import { addOriginals, backupZip, checksum } from "../app/backups/archive.ts"
import { galleryDocument } from "./gallery-export-program.ts"

test("gallery embeds only inline HTML, with restrictions before the work", () => {
  const html = "<!doctype html><html><head><title>Étude</title></head><body><canvas></canvas></body></html>"
  const doc = galleryDocument("data:text/html;base64," + Buffer.from(html).toString("base64"))
  assert.ok(doc)
  assert.equal(doc, galleryDocument("data:text/html;charset=utf-8," + encodeURIComponent(html)))
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("<title>"))
  assert.match(doc, /default-src 'none'/)
  assert.match(doc, /<title>Étude<\/title>/)
  assert.equal(galleryDocument("https://pnd.fyi"), null)
  assert.equal(galleryDocument("data:text/plain,Hello"), null)
  assert.equal(galleryDocument("data:text/html;base64,????"), null)
})

test("local ZIP preserves duplicate names, exact bytes, checksums and playback notes", async () => {
  const source = new File(["123456789"], "image.gif")
  const duplicate = new File(["Étude"], "image.gif")
  const files = await addOriginals([], [source, duplicate])
  const copy = new File(["123456789"], "renamed.gif")
  assert.equal(await checksum(copy), files[0].sha256)
  assert.notEqual(files[0].sha256, files[1].sha256)
  const notes = { title: "Étude </script>", artist: "A & B", playbackNotes: "Loop twice" }
  const archive = await backupZip(files, notes)
  const bytes = Buffer.from(await archive.arrayBuffer())
  const end = bytes.length - 22
  assert.equal(bytes.readUInt32LE(end), 0x06054b50)
  assert.equal(bytes.readUInt16LE(end + 10), 4)
  let directory = bytes.readUInt32LE(end + 16)
  const entries = new Map<string, Buffer>()
  while (directory < end) {
    assert.equal(bytes.readUInt32LE(directory), 0x02014b50)
    const offset = bytes.readUInt32LE(directory + 42)
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50)
    const length = bytes.readUInt16LE(directory + 28)
    const name = bytes.toString("utf8", directory + 46, directory + 46 + length)
    const start = offset + 30 + length
    entries.set(name, bytes.subarray(start, start + bytes.readUInt32LE(directory + 24)))
    directory += 46 + length
  }
  assert.equal(directory, end)
  assert.equal(bytes.readUInt32LE(14), 0xcbf43926) // CRC-32 check value for 123456789
  assert.equal(entries.get("files/001-image.gif")?.toString(), await source.text())
  assert.equal(entries.get("files/002-image.gif")?.toString(), await duplicate.text())
  const manifest = JSON.parse(entries.get("manifest.json")!.toString())
  assert.equal(manifest.entries[1].sha256, files[1].sha256)
  assert.equal(manifest.playbackNotes, notes.playbackNotes)
  assert.equal(manifest.title, notes.title)
  assert.equal(entries.get("check.html")!.toString().includes(notes.title), false)
})

test("an over-limit backup rejects the entire addition", async () => {
  const original = new File(["abc"], "work.txt")
  await assert.rejects(addOriginals([], Array(201).fill(original)), /200 files/)
})
