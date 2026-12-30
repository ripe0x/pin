import styles from "./tbd.module.css"

export function HowItWorks() {
  return <details className={styles.help}>
    <summary>What is TBD?</summary>
    <div>
      <p>TBD lets artists fund a new work by selling tokens before the work exists.</p>
      <p>You set the price, minimum number of sales, and deadline. If you reach the goal, you can claim an advance after the sale. The rest, less a 3% fee, is released over time.</p>
      <p>Collectors receive numbered tokens. When you publish the finished work, it appears on those tokens.</p>
      <p>If sales fall short, collectors can claim a full refund. Once funded, they can return a token for its unreleased share while exits are open. Delivery depends on the artist.</p>
    </div>
  </details>
}
