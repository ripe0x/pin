/** Typed mint quantity. The box can be empty while typing; 0 stands for that. */
export function QuantityInput({ value, onChange, max, message, disabled, label, unit }: {
  value: number
  onChange: (value: number) => void
  max?: bigint | null
  message: string | null
  disabled?: boolean
  label: string
  unit: string
}) {
  return (
    <div>
      <label className="block">
        <span className="sr-only">{label}</span>
        <div className="flex items-stretch border border-gray-200 focus-within:border-gray-400 transition-colors">
          <input
            type="number"
            min={1}
            max={max ? max.toString() : undefined}
            step={1}
            inputMode="numeric"
            value={value || ""}
            onChange={(e) => onChange(Number(e.target.value) || 0)}
            disabled={disabled}
            aria-invalid={!!message && value !== 0}
            className="w-0 flex-1 px-3 py-3 text-sm font-mono tabular-nums outline-none disabled:opacity-40"
          />
          <span className="flex items-center px-3 text-xs font-mono uppercase tracking-wider text-gray-500 border-l border-gray-200">
            {unit}
          </span>
        </div>
      </label>
      <p role="status" className="mt-1.5 text-xs text-gray-500 empty:hidden">{message}</p>
    </div>
  )
}
