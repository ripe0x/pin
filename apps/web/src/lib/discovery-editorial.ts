import type { GalleryWork } from "@/lib/discovery"
import { resolveMintCollection } from "@/lib/mint-collections"

// Editorial selections from the work pages. A link identifies the source
// token and its description, never a current listing or an artist endorsement.
export function editorialWorks(): GalleryWork[] {
  const ripe = {
    name: "ripe",
    ens: "ripe0x.eth",
    href: "/artist/0xcb43078c32423f5348cab5885911c3b5fae217f9",
  }
  const b888b = { name: "b888b.eth", href: "/artist/0xfc8f57a04f4df6f167599162bf5fdaa098ac18cc" }
  const form = resolveMintCollection("form-of-solitude")
  const works: GalleryWork[] = [
    {
      title: "Departure",
      artist: b888b,
      href: "/0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0/79",
      image: "https://arweave.net/CGwVQYqBEt3lI1j_X2Xy_8_pnh2h81kiiyNi1WX1pQ4",
      ratio: 1023 / 1537,
      note: "the hardest part is already behind",
    },
    {
      title: "I'm Ghost",
      artist: { name: "obi.eth", href: "/artist/0x471af249c8352daadff938caffe5c7320fcddc7d" },
      href: "/0x3b3ee1931dc30c1957379fac9aba94d1c48a5405/75709",
      image: "https://ipfs.filebase.io/ipfs/QmbCj6EjgLvDT7oNy7WyuE9y2DvtsQaREd4AqZtFbhRZQi/nft.jpg",
      ratio: 800 / 534,
      note: "Experiments in long exposure photography sent me following the light.",
    },
  ]
  if (form?.hero.kind === "static") {
    works.push({
      title: form.name,
      artist: { name: "Anton Dubrovin", href: "/artist/anton-dubrovin" },
      href: `/mint/${form.slug}`,
      image: form.hero.url,
      ratio: 1,
    })
  }
  return [...works, {
    title: "ᵐᵉˡᵗ.jpeg",
    artist: { name: "grebenshyo.eth", href: "/artist/0x7a35a82ec21812559a016aae24ced68d0193100b" },
    href: "/0xa8a811098ddd39602cb70cc5a507097e5b48aa4b/14",
    image: "https://ipfs.filebase.io/ipfs/Qma5cfHBshB5MPofo3nUZ3oajeBJ1qLCYB4CRkHoem1geF/.jpg",
    ratio: 2 / 3,
  }, {
    title: "Homage to the Punk",
    artist: ripe,
    href: "/collections/homage",
    image: "/homage/article/01_hero_grid.gif",
    ratio: 1,
  }, {
    title: "Hermit",
    artist: { name: "daisa.eth", href: "/artist/0xa867126424924af383490bb3fb521de8f49fad0d" },
    href: "/0x40ff11caa0bf141ab9e7c6c45a4daffad64f7253/1",
    image: "https://nft-cdn.alchemy.com/eth-mainnet/afdb19816c6abc1363855b90fb805ed2",
    ratio: 2 / 3,
    note: "The lonely journey to the inside self.",
  }, {
    title: "the burden of existence",
    artist: b888b,
    href: "/0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0/94",
    image: "https://arweave.net/ZMHqus-mo0dRGIMJw44XU_xzNsLnqMUoQ6GJqg2QdJ4",
    ratio: 2 / 3,
  }, {
    title: "Paint Squiggle",
    artist: { name: "ansia.eth", href: "/artist/0xd910201439151ab8d3a2601a99b1f70347b92a3d" },
    href: "/0x468e9c91724bbb036ea44b836ddde2d40482fae9/5",
    image: "https://nft-cdn.alchemy.com/eth-mainnet/f0789778eb060b6a2d12f0afb348606d",
    ratio: 1,
  }, {
    title: "Singularity",
    artist: ripe,
    href: "/archive/singularity",
    image: "/archive/singularity.gif",
    ratio: 2378 / 530,
  }, {
    title: "everywhere but here",
    artist: b888b,
    href: "/0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0/95",
    image: "https://arweave.net/77t_xfhlSMoH7hF3P2n2l0BYL9rFKTi9G0d_01TiC30",
    ratio: 2 / 3,
  }, {
    title: "Love Thy Neighbour",
    artist: { name: "agrimony.eth", href: "/artist/0xdb3ec7b16fd60fb4fdb58a438bd8af57d8d3a91c" },
    href: "/0x7d00245705f749e702ce10a1534c35727da88639/6",
    image: "https://nft-cdn.alchemy.com/eth-mainnet/272bda0184ac8885778911d9b7a473b2",
    ratio: 4 / 5,
  }, {
    title: "Miami Beach",
    artist: { name: "brandondonnelly.eth", href: "/artist/0xd496380248f848c1cab3e3b0f1106302b9a3cf0b" },
    href: "/0x88be420d31136955c522cfc82ce737b85ae451b6/1",
    image: "https://nft-cdn.alchemy.com/eth-mainnet/efc0a6d537ca902ce88ec7827ed3cbfa",
    ratio: 3137 / 4704,
  }, {
    title: "L’Orage Arrive",
    artist: { name: "4448digitalart.eth", href: "/artist/0xba83e03d4e7a2cedde43553d4caf9a16ffe4a59d" },
    href: "/0xb491b139b51b2fe0701e425f6337f6d41c1ca1f5/4",
    image: "https://nft-cdn.alchemy.com/eth-mainnet/c55d4a7fdd3a8f5157f5f23b37e0645d",
    ratio: 800 / 533,
    note: "The air is still but not for long. Far away, a storm is coming.",
  }]
}
