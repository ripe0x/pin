import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { tokenPreview } from "./token-preview.js"

// Digests of the decoded Solidity SVGs after tokenURI on the local EVM.
// Keep the fixtures independent of the JS renderer and its glyph data.
const examples: [string, string, string, number, string][] = [
  ["Intervals", "ripe", "3", 32, "d3876bf8e4e0e47712d28156ac7575d8e566b77b4d4215245b956e09f465c7a6"],
  ["Air", "the department of light", "44", 7, "4557989a60f3a4dec391f2b369af4a4769945f8777928c5c4bd3c89a51bce017"],
  ["Afterimage", "ripe", "17", 30, "a44db37af851236ca060e55745a013fa166f4ec07d3ab8353b060d2fe20d4df6"],
  ["Soft Focus", "luca.eth", "7", 225, "521e9f1e5831201f63c0c8625d35e1c3227626f3f944a7bf88ac2bad5d82a355"],
  ["Public Record", "facsimile", "24", 10, "6e9026ebc6f56be0ba0d9cad77afb472d5de631b1dfe7624a7a7be0241d91260"],
  ["A Short History of Everything That Never Happened", "Margaret Liu & Francesca D’Amico", "28", 12, "c71481c1dc93eb84699729500ba25ba05b4035f426bb5bf420c61efc5576350a"],
  ["The Shape of an Absence", "northwindow", "9", 7, "36b9f8e480ac41e3f71e2da00be0d366a4e4457e11ec2facc37cf13a8778b2ad"],
  ["Blue Hour", "Mayumi Ito", "112", 87, "e8be4f8c5f2ff73344595f47ae172cb6ff19943ef1192ca8d1422d286d880088"],
  ["Untitled (Proof No. 4)", "Andrés Villalba", "4", 75, "166a609a784cc444e9e72bbfa429532b461a4097d43b6d17dbaae701f15cef67"],
  ["1982", "Paul Okafor", "52", 8, "435b05c7e26152eff97b84d7086818270e6aa1c7527edd8abb2c56783d86ce3e"],
  ["The View From the Last Seat on the Train Home", "jules.eth", "58", 51, "833675defc22cbaf0851d7cd0688e38ae8693b2b2e69ef5dc31b188185bc4209"],
  ["Still Life", "Emma Cho & Santiago Ortega", "15", 4, "040743f4bea8e4ca7f2136735cfcb57328622ec225af64ee07d578e32924100c"],
  ["A Recording of Every Train That Passed the House on the Night You Were Born", "Alejandra Sosa & Maxine Fields", "87", 147, "513b997c8905c1d9c2dcda96525c672a051891ade1011ab7f4d9b5283832c2d1"],
  ["32° North", "Inés & Lou", "12", 68, "2f6be2238ade70161a08308e13ba4a531b9e353bdc4f8a2c8aba83a151157fb8"],
  ["Dot", "Jo Park", "52", 1, "b10d9f6e7c0307f85b81a0d96f76e0836148e8732e3d09a17e65a34ec78d7a90"],
  ["Watermark", "openoffice", "5", 93, "5985165da85476dfa2cda703cc2a707ecd94e7f30d18f496d014b4b3f127c1de"],
  ["A Catalogue of All the Shades of Blue That Appeared on a Screen Between Midnight and Sunrise in 2006", "The Society for the Study of Color and the Preservation of Moving Images", "30", 1, "2a1e076799a7d399ad98b8667eaf1d55e7d5bf8019b180c218fe5b165385a6da"],
  ["spare key", "A. Rose", "77", 32, "965fd8709d5a789c44c1408d8128a1f4db50966e5b00dc447f0a86f3abd9682a"],
  ["Monument, 1:1", "Stone & Air", "125", 102, "d4c1041661f2d696d0e7324313d869338d362e54a6ea642ab125d5ec55be3bd1"],
  ["Fugue", "Daniel Wei & Florian Atwood", "467", 99, "157285de5e3af928141d9fdf46f0408add8169180ab6197ad8d320538ac1230d"],
  ["Blind Carbon Copy", "ctrl.p", "2", 4, "2119c419b8ecc39b447a7572beb1a15638d75e5339c192ce210a1f6a126db24c"],
  ["Double Take", "Julie Rhodes", "14", 120, "ff4c7e774b3942acb9aefb848db458ec00bfd18282ce3a906af4f67fe065c2ec"],
  ["X", "ripe", "8", 10, "4486f99947276f587dfc203920d37c48bd80fe4af1052f242110c511dc1c0326"],
  ["What We Kept When We Left", "María José Rivera & Leo Kim", "19", 59, "749da0c73d41110f2dcd5df2dc044863969ee614316871d74bea03d52e675013"],
  ["東京の夜", "ripe", "1", 7, "bf35954f97a9b2bddd3bea2354d8a303cdef2e8bc717b93569ce9d9ff4b25106"],
  ["Intervals", "Łukasz", "1", 7, "2a962440c8dd0f524d3c1b0f09df8060b32adfa9991f1833321b887a7d002b28"],
  ["Sun ☀ & <Moon>", "Māris", "1", 7, "cc8251315444ed789defc8a16c05d7f35cac54290913cccac6826478b4ada5af"],
  ["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京", "1", 7, "9f4086d6887637bae4faf16e82629042fb9a0fa28b16df0fdbcb3da7fc2f25c7"],
]

test("preview agrees with the gallery and native text fixtures", () => {
  for (const [title, artist, id, seed, digest] of examples) {
    const svg = tokenPreview(title, artist, id, seed)
    assert.equal(createHash("sha256").update(svg).digest("hex"), digest, title)
  }
})

test("token numbers never influence the composition", () => {
  for (const seed of [0, 1, 7, 10, 32, 0xffffffff]) {
    const art = (id: string) => {
      const svg = tokenPreview("Air", "ripe", id, seed)
      return svg.slice(svg.indexOf("</defs>"), svg.indexOf('<g id="footer">'))
    }
    assert.equal(art("1"), art("0"))
    assert.equal(art("1"), art(((1n << 256n) - 1n).toString()))
  }
  assert.equal(tokenPreview("Air", "ripe", "1"), tokenPreview("Air", "ripe", "1", 32))
  assert.notEqual(tokenPreview("Air", "ripe", "1", 7), tokenPreview("Air", "ripe", "1", 32))
  assert.match(tokenPreview("Air", "", "0"), /<title>Air<\/title>/)
})

test("title frames reuse paths and keep every fragment local", () => {
  const svg = tokenPreview("Air", "ripe", "44", 7)
  const links = [...svg.matchAll(/href="([^"]+)"/g)].map(m => m[1])
  assert.ok(links.filter(x => x === "#l0").length > 4)
  assert.doesNotMatch(svg, /<text|font-family|<image/)
  for (const link of links) {
    assert.match(link, /^#[lp]\d+$/)
    assert.ok(svg.includes('id="' + link.slice(1) + '"'))
  }
})

test("field fallback escapes XML and keeps the other field outlined", () => {
  const svg = tokenPreview("猫</text><script>&", "Zoë", "1", 7)
  assert.doesNotMatch(svg, /<script>/i)
  assert.match(svg, /猫&lt;\/text&gt;&lt;script&gt;&amp;/)
  assert.match(svg, /<text /)
  assert.doesNotMatch(svg.slice(svg.indexOf('<g id="footer">')), /<text /)
  assert.match(tokenPreview("Air", "東京", "1", 7), /<text [^>]*>東京<\/text>/)
})

test("draft previews handle input boundaries without breaking the image URL", () => {
  const title = "W".repeat(100)
  const credit = "X".repeat(72)
  for (const seed of [0, 7, 20, 47]) {
    const svg = tokenPreview(title, credit, "1", seed)
    assert.ok(svg.includes(credit + " · " + title + " #1"))
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/)
  }
  assert.match(tokenPreview("  ", "", "1"), /<title>Untitled #1<\/title>/)
  assert.doesNotThrow(() => encodeURIComponent(tokenPreview("a\ud800", "🖼".repeat(45), "1")))
  assert.throws(() => tokenPreview("Air", "", "1", -1), RangeError)
  assert.throws(() => tokenPreview("Air", "", "1", 2 ** 32), RangeError)
  assert.throws(() => tokenPreview("Air", "", "<b>"), RangeError)
})
