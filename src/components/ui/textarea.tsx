import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-24 w-full rounded-control border border-input bg-panel px-3 py-2.5 text-base text-ink transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-bg disabled:opacity-50 aria-invalid:border-danger aria-invalid:border-[1.5px]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
