/**
 * Async server component that renders the cached lifetime supporter
 * list for the FundingWorksRipe campaign as a small "X supporters. Y
 * mints. Thank you." section on the About page.
 * Owns its own lead line so the entire thank-you block disappears
 * cleanly when no supporters resolve (cold RPC outage, fresh deploy,
 * etc.).
 *
 * Data is served from the two-layer cache; cold path (once per 24h
 * across all sandboxes) is a single `getLogs` + opportunistic ENS.
 */
import { getFundingWorksSupporters } from "@/lib/funding-works-supporters"
import { truncateAddress } from "./home/v2/format"

export async function SupportersList() {
  const { supporters, totalSupporters, totalMints } =
    await getFundingWorksSupporters()
  if (supporters.length === 0) return null

  return (
    <section className="pnd-tool-section">
      <h2 className="pnd-tool-heading">Supporters</h2>
      <p className="mt-3 text-sm text-gray-500">
        {totalSupporters} supporters. {totalMints} mints. Thank you.
      </p>
      <ul className="mt-3 columns-2 sm:columns-3 gap-x-6 text-sm leading-relaxed list-none p-0">
        {supporters.map((s) => (
          <li key={s.address} className="break-inside-avoid">
            <a
              href={`https://evm.now/address/${s.address}`}
              target="_blank"
              rel="noopener noreferrer"
              title={s.address}
              className={`block truncate transition-colors hover:underline ${
                s.ensName ? "text-gray-600" : "text-gray-500"
              }`}
            >
              {s.ensName ?? truncateAddress(s.address)}
              <span className="text-gray-400"> × {s.mintCount}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
