import { FEE_BPS } from "@/lib/tbd-draft"
import styles from "./tbd.module.css"

export function HowItWorks() {
  const fee = Number(FEE_BPS) / 100
  return <details className={styles.help}>
    <summary>What is TBD?</summary>
    <div>
      <p>Artists fund new work by selling numbered tokens. When the artist publishes the work, it appears on each token.</p>
      <p>If the sale reaches its goal, the artist gets an advance and the balance over time. PND takes {fee}%.</p>
      <p>If the sale falls short, collectors can claim a full refund. After funding, they can burn their token for the unreleased balance while exits are open. Delivery isn’t guaranteed.</p>
    </div>
  </details>
}
