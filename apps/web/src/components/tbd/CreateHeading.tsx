import { rehearsal } from "@/lib/tbd-time"
import gallery from "../discovery/pages.module.css"
import styles from "./tbd.module.css"

export function CreateHeading() {
  return <header className={styles.toolbar}>
    {rehearsal && <small>Sepolia rehearsal · All durations in minutes</small>}
    <h1>Create a campaign</h1>
    <p>Collectors buy numbered tokens to fund your next artwork. Once you finish the work, you add it to all their tokens at once.</p>
  </header>
}

export function CreateLoading() {
  return <div className={`${gallery.split} ${styles.workspace}`} aria-busy="true">
    <div className={styles.token} />
    <div className={styles.editor}><CreateHeading /></div>
  </div>
}
