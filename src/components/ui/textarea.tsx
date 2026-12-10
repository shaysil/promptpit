import * as React from "react"
import { fieldDir } from "@/lib/fieldDir"
import { cn } from "@/lib/utils"

function Textarea({ className, dir, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      dir={fieldDir(dir, props.value, props.placeholder)}
      className={cn(
        "flex field-sizing-content min-h-12 w-full rounded-panel border border-input bg-bg px-3 py-2.5 text-base text-ink transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-surface disabled:opacity-50 aria-invalid:border-danger aria-invalid:border-[1.5px]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
