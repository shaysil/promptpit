import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border-2 transition-colors after:absolute after:-inset-x-1 after:-inset-y-2.5 data-checked:border-brand data-checked:bg-brand dark:data-checked:border-nav-on data-unchecked:border-muted data-unchecked:bg-line data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-invalid:border-danger!",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 rounded-pill transition-transform duration-150 data-unchecked:translate-x-0 data-unchecked:bg-muted data-checked:translate-x-5 data-checked:bg-primary-foreground rtl:data-checked:-translate-x-5"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
