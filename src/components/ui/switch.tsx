import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border-2 border-transparent transition-colors after:absolute after:-inset-x-1 after:-inset-y-2.5 data-checked:bg-brand data-unchecked:bg-muted data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-invalid:border-danger",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 rounded-pill bg-primary-foreground transition-transform duration-150 data-unchecked:translate-x-0 data-checked:translate-x-5 rtl:data-checked:-translate-x-5"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
