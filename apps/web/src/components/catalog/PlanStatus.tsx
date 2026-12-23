/** What the owner sees while an import plan loads, or when it cannot. */
export function PlanStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  return (
    <p role="status" className="rounded-md border border-gray-200 p-4 text-sm text-gray-600">
      {failed ? (
        <>
          Couldn&rsquo;t load your indexed work.{" "}
          <button type="button" onClick={retry} className="underline underline-offset-4">Try again</button>
        </>
      ) : "Loading your indexed work…"}
    </p>
  )
}
