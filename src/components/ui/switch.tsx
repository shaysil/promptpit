import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "@/lib/utils"

// The checked track is ink, not vermilion: `--brand` is reserved for prompts, posting and unread (SPEC §7.1).
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border-2 transition-colors hit-area data-checked:border-ink data-checked:bg-ink data-unchecked:border-muted data-unchecked:bg-line data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-invalid:border-danger!",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 rounded-pill transition-transform duration-150 data-unchecked:translate-x-0 data-unchecked:bg-muted data-checked:translate-x-5 data-checked:bg-bg rtl:data-checked:-translate-x-5"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
