// Separate from the production scheduler. Run only against the rehearsal database.
import { startTbdHistory } from "./tbd-sepolia.ts"
import { startAlerts } from "./tbd-alerts.ts"
if (process.env.NEXT_PUBLIC_TBD_REHEARSAL !== "1" || process.env.NEXT_PUBLIC_USE_SEPOLIA !== "1" ||
    !process.env.TBD_SEPOLIA_RPC_URL) throw Error("Expected rehearsal settings")
await startTbdHistory(process.env.TBD_SEPOLIA_RPC_URL)
startAlerts()
setInterval(() => {}, 60_000)
