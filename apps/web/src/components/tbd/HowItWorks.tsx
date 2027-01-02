import { durationText, graceSeconds, rehearsal, period } from "@/lib/tbd-time"
import { useState, type ReactNode } from "react"
import { payoutAtDay, eth, FEE_BPS, type Fields } from "@/lib/tbd-draft"
import { Icon } from "../artist-page/PageChrome"
import gallery from "../discovery/pages.module.css"
import styles from "./tbd.module.css"

const feePercent = Number(FEE_BPS) / 100
const questions = [
  ["How far along does the work need to be?",
    "An idea is enough. Describe what you want to make and what collectors will receive. You can share a timeline if you have one."],
  ["What if the campaign misses its goal?",
    "The artist receives nothing. Once the sale settles, each token holder can return their token for a full refund of the purchase price."],
  ["Can artists share progress?",
    "Yes. Artists can post notes and images as they work, or wait until the piece is finished."],
  ["Can I transfer or sell my token?",
    "Yes. The new owner receives the edition and any remaining refund rights."],
  ["Can the artist offer more copies later?",
    "Only if there’s room in the edition. Artists can reserve copies for later or offer unsold copies. The price for later sales must be at least the early price."],
  ["How do refunds work after funding?",
    "An early collector can give up their copy by burning the token. They receive whatever is still waiting to be released for that copy. The advance, the PND fee, and funds already released to the artist stay paid.",
    `The refund window closes at the end of the payout period or ${durationText(graceSeconds)} after the artist marks the work complete, whichever comes first. Any remaining funds then go to the artist.`],
  ["What if the work is never finished?",
    "The payout schedule continues even if the artwork hasn’t been added. The artist can mark the work complete separately from adding the artwork. Once the refund window closes, collectors keep their tokens but can no longer recover funds."],
  ["What does PND charge?",
    `PND takes ${feePercent}% of each sale, including later sales. If the campaign misses its goal, PND takes nothing. Ethereum transaction fees are separate.`],
]

function Mark({ type }: { type: "edition" | "release" | "work" }) {
  return <svg className={styles.mark} viewBox="0 0 144 100" fill="currentColor" aria-hidden="true">
    {type === "edition" && Array.from({ length: 9 }, (_, i) =>
      <path key={i} transform={`translate(${(i % 3) * 35} ${Math.floor(i / 3) * 35})`}
        d="M0 0h10L0 10zM30 0H20l10 10zM0 30h10L0 20zM30 30H20l10-10z" />)}
    {type === "release" && <>
      <path d="M0 7H48V93H0Z" />
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={52 + i * 10} y="7" width={9 - i * .83} height="86" />)}
    </>}
    {type === "work" && <>
      <path d="M0 0h26L0 26zM100 0H74l26 26zM0 100h26L0 74zM100 100H74l26-26z" />
      <circle cx="50" cy="50" r="32" />
    </>}
  </svg>
}

function Timeline({ estimate }: { estimate: Fields }) {
  const [day, setDay] = useState(0)
  const { total, artist, remaining, refund, fees } = payoutAtDay(estimate, day)
  function amount(value: bigint) {
    if (!total) return "… ETH"
    const step = 10n ** 13n
    if (value && value < step) return "<0.00001 ETH"
    const rounded = (value + step / 2n) / step * step
    return rounded === value ? eth(value) : "≈" + eth(rounded)
  }
  const width = (value: bigint) => total ? Number(value * 10000n / total) / 100 + "%" : "0%"
  return <section className={styles.example} aria-labelledby="example-title">
    <div>
      <h2 id="example-title">If you raise <em>{amount(total)}</em></h2>
      <p>Artists choose their advance and payout schedule. This example starts with a {estimate.advance}% advance and releases the balance over {period(estimate.stream)}.</p>
      <a href="#project">Edit the numbers <span aria-hidden="true">↑</span></a>
    </div>
    <div>
      <label className={styles.days} htmlFor="payout-day">{rehearsal?"Minute":"Day"} {day} <span>of {estimate.stream}</span></label>
      <input className={styles.scrub} id="payout-day" type="range" min="0" max={estimate.stream} value={day}
        aria-label={rehearsal?"Minutes since funding":"Days since funding"} aria-valuetext={`${rehearsal?"Minute":"Day"} ${day} of ${estimate.stream}`}
        onChange={event => setDay(event.currentTarget.valueAsNumber)} />
      <div className={styles.allocation} aria-hidden="true">
        <span style={{ width: width(artist) }} />
        <span style={{ width: width(remaining) }} />
        <span style={{ width: width(fees) }} />
      </div>
      <dl>
        <div><dt>Available to artist</dt><dd>{amount(artist)}</dd></div>
        <div><dt>Remaining balance</dt><dd>{amount(remaining)}</dd></div>
        <div><dt>PND fee · {feePercent}%</dt><dd>{amount(fees)}</dd></div>
        <div aria-live="polite" aria-atomic="true"><dt>Refundable per token</dt><dd>{amount(refund)}</dd></div>
      </dl>
      <p>Early collectors can return their token for its share of the remaining balance. This example assumes no returns or early completion.</p>
    </div>
  </section>
}

export function HowItWorks({ estimate, children }: { estimate: Fields; children: ReactNode }) {
  return <div className={styles.product}>
    <section className={styles.how} id="how-it-works" aria-labelledby="how-title">
      <h2 id="how-title">How TBD works</h2>
      <ol className={styles.steps}>
        <li>
          <Mark type="edition" />
          <h3>Offer an edition</h3>
          <p>An artist proposes a new work and sets a funding goal. Collectors buy copies in advance and receive a numbered token for each one.</p>
        </li>
        <li>
          <Mark type="release" />
          <h3>Fund the work</h3>
          <p>If the campaign reaches its goal, the artist can claim an advance once the sale ends. The rest becomes available over time.</p>
        </li>
        <li>
          <Mark type="work" />
          <h3>Complete the edition</h3>
          <p>The artist adds the finished work to every token at once. Each collector keeps the same token and edition number.</p>
        </li>
      </ol>
    </section>
    <section className={styles.collect} aria-labelledby="collect-title">
      <div>
        <h2 id="collect-title">Collect a work <em>into existence.</em></h2>
        <p>By collecting early, you help make the work possible and secure a copy. Some editions are only available during the campaign. If the artist offers more copies later, they may cost more.</p>
      </div>
      <figure>
        <div>{children}</div>
        <figcaption>Explore the editions. Each copy has its own number.</figcaption>
      </figure>
    </section>
    <Timeline estimate={estimate} />
    <section className={styles.questions} aria-labelledby="faq-title">
      <h2 id="faq-title">Questions</h2>
      <div>
        {questions.map(([title, ...answer]) => <details key={title} className={gallery.details}>
          <summary className={gallery.row}>{title}<Icon name="plus" /></summary>
          <div>{answer.map(text => <p key={text}>{text}</p>)}</div>
        </details>)}
        <button className={styles.primary} form="project" type="submit">Create a campaign <span aria-hidden="true">→</span></button>
      </div>
    </section>
  </div>
}
