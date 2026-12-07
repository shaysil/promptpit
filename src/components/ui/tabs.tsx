import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cn } from "@/lib/utils"

// Underlined tabs (SPEC §7.4): 42px tall, 15px; active is `--brand-text` at weight 600 with a 3px `--brand` bar, inactive
// is `--muted` at 500, and a 1px `--line` runs under the row. The bar sits on the row's line (`-bottom-px`); the 44px hit
// area comes from the shared `hit-area` utility (::after), so the bar uses ::before.
function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("group/tabs flex flex-col gap-3", className)}
      {...props}
    />
  )
}

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn("flex w-full items-stretch gap-6 border-b border-line", className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[42px] items-center justify-center gap-1.5 px-0.5 text-[15px] leading-[1.2] font-medium whitespace-nowrap text-muted transition-colors hit-area before:absolute before:inset-x-0 before:-bottom-px before:h-[3px] before:bg-transparent before:content-[''] data-active:font-semibold data-active:text-brand-text data-active:before:bg-brand-mark disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
