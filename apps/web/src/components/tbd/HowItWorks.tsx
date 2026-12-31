import { calculate, eth, EXIT_GRACE_DAYS, FEE_BPS, type Fields } from "@/lib/tbd-draft"
import { Icon } from "../artist-page/PageChrome"
import gallery from "../discovery/pages.module.css"
import styles from "./tbd.module.css"

const feePercent = Number(FEE_BPS) / 100
const questions = [
  ["Do I need to have started the artwork?",
    "No. You can start with an idea. You decide how much to share while you work, and you don’t need to promise a delivery date."],
  ["Why collect early?",
    "Your purchase helps the artist reach the minimum they need to make the work. You secure a copy while it’s available. The artist may charge more later or have no copies left to sell."],
  ["What if the campaign falls short?",
    "The artist receives nothing. Once the sale settles, each holder can return their token for a full refund."],
  ["What if the artist never finishes?",
    `Delivery isn’t guaranteed. After funding, a holder can burn their token to reclaim the money still waiting to be released for that copy. That amount falls over time and can reach zero. The advance and the PND fee aren’t refundable.`,
    `Refunds close when the payout period ends or ${EXIT_GRACE_DAYS} days after the artist marks the work complete, whichever comes first. The artist can mark it complete before adding the artwork.`],
  ["Can I sell more copies later?",
    "Yes, if the edition has room. You can reserve copies for later or offer unsold slots. The minimum price for later sales can’t be lower than the early price."],
  ["What does PND charge?",
    `PND takes ${feePercent}% of each sale, including later sales. If the campaign misses its goal, PND takes nothing. Ethereum transaction fees are separate.`],
]

function Mark({ type }: { type: "edition" | "release" | "work" }) {
  return <svg className={styles.mark} viewBox="0 0 144 100" fill="currentColor" aria-hidden="true">
    {type === "edition" && Array.from({ length: 5 }, (_, i) =>
      <g key={i} transform={`translate(${i * 16} ${i * 3})`}>
        <path d="M0 0H65V86H0Z" stroke="var(--paper)" strokeWidth="3" />
        {i === 4 && <path fill="var(--paper)" d="M8 8h11L8 19zM57 8H46l11 11zM8 78h11L8 67zM57 78H46L57 67z" />}
      </g>)}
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

export function HowItWorks({ estimate }: { estimate: Fields }) {
  const { total, count, advance, locked, fee } = calculate(estimate)
  const amount = (value: bigint) => total ? eth(value * count) : "… ETH"
  return <div className={styles.product}>
    <section className={styles.how} id="how-it-works" aria-labelledby="how-title">
      <h2 id="how-title">How TBD works</h2>
      <ol className={styles.steps}>
        <li>
          <Mark type="edition" />
          <h3>Sell an edition in advance</h3>
          <p>Describe the work you want to make. Set a price, a minimum number of sales, and how long the sale runs. Each collector gets a numbered token.</p>
        </li>
        <li>
          <Mark type="release" />
          <h3>Get paid as you work</h3>
          <p>If you reach your goal, you can claim an advance when the sale settles. The rest becomes available over time. You choose the payout schedule.</p>
        </li>
        <li>
          <Mark type="work" />
          <h3>Share the finished work</h3>
          <p>When you’re ready, add the artwork to the edition. Every collector’s token updates at once. They keep their original number.</p>
        </li>
      </ol>
    </section>
    <section className={styles.example} aria-labelledby="example-title">
      <div>
        <h2 id="example-title">If you raise <em>{total ? eth(total) : "… ETH"}</em></h2>
        <a href="#project">Edit the numbers <span aria-hidden="true">↑</span></a>
      </div>
      <div>
        <div className={styles.allocation} aria-hidden="true">
          <span style={{width: estimate.advance + "%"}} />
          <span />
          <span style={{width: feePercent + "%"}} />
        </div>
        <dl>
          <div><dt>Advance · {estimate.advance}%</dt><dd>{amount(advance)}</dd></div>
          <div><dt>Over {estimate.stream} days</dt><dd>Up to {amount(locked)}</dd></div>
          <div><dt>PND fee · {feePercent}%</dt><dd>{amount(fee)}</dd></div>
        </dl>
        <p>You can change the advance and timing. If a collector exits early, they get back the unreleased balance for their copy.</p>
      </div>
    </section>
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
