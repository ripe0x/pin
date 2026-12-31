/** What a collection approval allows. Shown wherever a flow can ask for one. */
export function ApprovalNotice({ multiple = false }: { multiple?: boolean }) {
  return (
    <p className="text-xs text-gray-500">
      {multiple
        ? "Each new collection needs an approval first. It lets your auction house transfer any token you own in that collection until you revoke it."
        : "Approval lets your auction house transfer any token you own in this collection until you revoke it."}
    </p>
  )
}
