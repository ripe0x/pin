// Inlined into each downloaded HTML file. No framework or server required.
"use strict"
const profile = JSON.parse(document.getElementById("gallery-data").textContent)
const works = profile.items
const header = document.querySelector("header")
const root = document.querySelector("main")
const panel = document.querySelector("dialog")
const icons = {
  next: "M3 12h18m-7-7 7 7-7 7",
  prev: "M21 12H3m7-7-7 7 7 7",
  open: "M5 19 19 5M6 5h13v13",
  more: "M1 10v-7h7M16 3h7v7M1 14v7h7M16 21h7v-7",
  close: "M5 5l14 14m0-14L5 19",
}
let current = 0
let playing = false
let index = false
document.documentElement.dataset.tone = profile.tone
root.style.setProperty("--cols", Math.max(2, Math.min(5, works.length)))
const number = n => String(n).padStart(2, "0")

function element(tag, cls = "", ...children) {
  const node = document.createElement(tag)
  node.className = cls
  node.append(...children)
  return node
}

function icon(key) {
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(ns, "path")
  path.setAttribute("d", icons[key])
  svg.append(path)
  return svg
}

function action(label, run, cls = "", content = label) {
  const button = element("button", cls, content)
  button.setAttribute("aria-label", label)
  button.onclick = run
  return button
}

function link(url, title, cls = "line") {
  const a = element("a", cls, title, icon("open"))
  a.href = url
  a.target = "_blank"
  a.rel = "noopener noreferrer"
  return a
}

function picture(work) {
  const img = new Image()
  img.src = work.img
  img.draggable = false
  img.alt = work.title
  return img
}

function player(work) {
  const frame = document.createElement("iframe")
  frame.title = work.title
  frame.setAttribute("sandbox", "allow-scripts")
  frame.referrerPolicy = "no-referrer"
  frame.srcdoc = work.program
  return frame
}

function openPanel(title, ...content) {
  if (panel.open) panel.close()
  panel.setAttribute("aria-label", title)
  panel.className = "sheet"
  const close = action("Close", () => panel.close(), "exit", icon("close"))
  panel.replaceChildren(element("section", "", close, element("h2", "", title), ...content))
  panel.showModal()
  panel.scrollTop = 0
}

function about() {
  const { name, bio, address, website, extra, label } = profile
  openPanel(name,
    bio && element("p", "", bio),
    address && link("https://etherscan.io/address/" + address, "Artist wallet"),
    website && link(website, "Artist website"),
    extra && link(extra, label || new URL(extra).hostname),
    action("All works (" + works.length + ")", () => go("index"), "line"),
  )
}

function details() {
  const w = works[current]
  const label = w.auction ? "View auction" : w.video ? "Watch video" : "View work"
  openPanel(w.title,
    element("div", "summary", picture(w),
      element("div", "", profile.name, element("small", "", number(current + 1) + " / " + number(works.length)))),
    w.text && element("p", "", w.text),
    w.program ? element("p", "fine", "Playback uses the program and inputs saved at export.") : "",
    w.url && link(w.url, label, w.auction ? "call" : "line"),
    action("View full size", enlarge, "line"),
  )
}

function enlarge() {
  const w = works[current]
  if (panel.open) panel.close()
  panel.setAttribute("aria-label", w.title)
  panel.className = "lightbox"
  const close = action("Close full view", () => panel.close(), "exit", icon("close"))
  if (playing && w.program) {
    panel.classList.add("live")
    // Keep a single live render. The work resumes in the gallery on close.
    root.querySelector("iframe").remove()
    panel.replaceChildren(close, player(w))
  } else {
    const zoom = action("Toggle zoom", () => zoom.classList.toggle("closer"), "big", picture(w))
    panel.replaceChildren(close, zoom)
  }
  panel.showModal()
}

function show() {
  const w = works[current]
  const nav = element("nav", "",
    index ? action("Single work", () => go(current)) : action("Index", () => go("index")),
    profile.website && link(profile.website, "Website", "website"),
    action("About", about))
  header.replaceChildren(action(profile.name, () => go(""), "moniker"), nav)
  document.title = (index ? "" : w.title + " · ") + profile.name
  if (index) {
    root.className = works.every(work => work.program) ? "index program" : "index"
    root.replaceChildren(...works.map((work, i) => {
      const button = action(work.title, () => go(i), "entry", picture(work))
      button.append(element("div", "", element("small", "", number(i + 1)), work.title))
      return button
    }))
    return
  }
  root.className = w.program ? "solo program" : "solo"
  const caption = element("div", "caption",
    element("div", "number", number(current + 1), element("span", "", "/"), number(works.length)),
    element("h1", "", w.title))
  if (w.program) {
    caption.append(action(playing ? "Show still" : "Play work", () => {
      playing = !playing
      show()
      root.querySelector(".switchLive").focus({ preventScroll: true })
    }, "switchLive"))
  }
  const info = action(w.auction ? "Auction details" : "Work details", details, "textlink")
  info.append(icon("open"))
  caption.append(info)
  const mount = element("div", "mount", action("Enlarge " + w.title, enlarge, "piece", picture(w)))
  if (playing && w.program) mount.append(player(w))
  const rail = element("aside")
  rail.setAttribute("aria-label", "Selected works")
  works.forEach((work, i) => {
    const thumb = action(work.title, () => go(i), i === current ? "chosen" : "", picture(work))
    thumb.setAttribute("aria-current", String(i === current))
    rail.append(thumb)
  })
  const turn = element("div", "turn")
  if (works.length > 1) turn.append(
    action("Previous work", () => step(-1), "", icon("prev")),
    action("Next work", () => step(1), "", icon("next")))
  root.replaceChildren(caption, mount, rail, turn, action("View artwork only", enlarge, "expand", icon("more")))
  const chosen = rail.children[current]
  rail.scrollLeft = chosen.offsetLeft - rail.clientWidth / 2
  rail.scrollTop = chosen.offsetTop - rail.clientHeight / 2
}

function update(key) {
  if (panel.open) panel.close()
  playing = false
  index = key === "index" || (!key && profile.layout === "index")
  if (!index) current = works[Number(key) - 1] ? Number(key) - 1 : 0
  show()
  window.scrollTo(0, 0)
}

function go(destination) {
  const key = typeof destination === "number" ? String(destination + 1) : destination
  if (window !== window.top || location.hash.slice(1) === key) update(key)
  else location.hash = key
}

function step(delta) {
  go((current + works.length + delta) % works.length)
}

panel.onclick = event => { if (event.target === panel) panel.close() }
panel.onclose = () => {
  if (panel.open) return
  if (panel.classList.contains("live") && playing && !root.querySelector("iframe")) {
    root.querySelector(".mount").append(player(works[current]))
  }
  panel.replaceChildren()
}
window.addEventListener("keydown", event => {
  if (event.metaKey || event.ctrlKey || event.altKey || panel.open) return
  if (event.key === "ArrowRight") step(1)
  if (event.key === "ArrowLeft") step(-1)
  if (event.key === "Escape" && index) go(current)
  if (event.key.toLowerCase() === "i") go(index ? current : "index")
})
let start
root.addEventListener("touchstart", event => {
  start = event.touches.length === 1 && event.target.closest(".mount") ? event.touches[0] : null
}, { passive: true })
root.addEventListener("touchend", event => {
  if (!start) return
  const dx = event.changedTouches[0].clientX - start.clientX
  const dy = event.changedTouches[0].clientY - start.clientY
  if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx > 0 ? -1 : 1)
  start = null
}, { passive: true })
window.addEventListener("hashchange", () => update(location.hash.slice(1)))
update(location.hash.slice(1))
