// Dev-only component gallery (route /dev/ui, wired in M1.4, only when import.meta.env.DEV).
// Section headings and demo labels here are literal English on purpose (SPEC §9 exception for
// dev tools); everything the shared components render themselves still goes through i18n.
import { useState, type ReactNode } from 'react'
import { ChevronsUpDownIcon, CheckIcon, PlusIcon, TrashIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { ThemePref } from '@/data/ui-prefs'
import { useOverlay } from '@/app/overlay'
import { useTheme } from '@/design/theme'
import { detectLanguage, setLanguage, type Lang } from '@/i18n'
import { cn } from '@/lib/utils'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  )
}

function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>
}

const MODELS = ['Claude Sonnet', 'Claude Opus', 'GPT-5', 'Gemini 3 Pro', 'Llama 4']

const SAMPLE_PROMPT = `You are a senior reviewer. Read the diff below and list:
1. bugs that would reach production
2. missing tests
Keep each point to one line.`

/** The signature element (SPEC §7): vermilion prompt board in DM Mono (stop-gap until MR.4 rebuilds the gallery). */
function PromptBoard() {
  const [copied, setCopied] = useState(false)
  return (
    <div dir="ltr" className="overflow-hidden rounded-input bg-brand pb-3 text-brand-foreground">
      <div className="flex items-start justify-between ps-3.5">
        <span className="pt-3 text-xs font-semibold text-brand-foreground/85">Claude Sonnet</span>
        <button
          type="button"
          onClick={() => {
            setCopied(true)
            toast.success('Copied')
          }}
          className="relative min-h-11 rounded-es-[7px] bg-brand px-3.5 text-xs font-bold text-brand-foreground"
        >
          {copied ? 'Copied' : 'Copy prompt'}
        </button>
      </div>
      <pre className="m-0 px-3.5 pt-2 pb-1.5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
        {SAMPLE_PROMPT}
      </pre>
    </div>
  )
}

function SamplePost() {
  return (
    <article className="flex flex-col gap-3 rounded-bubble bg-panel p-3.5">
      <header className="flex items-center gap-2.5">
        <Avatar name="Maya Rosen" handle="maya-rosen" />
        <div className="flex flex-col leading-tight">
          <span className="font-semibold">Maya Rosen</span>
          <span className="text-xs text-muted-foreground">2 hours ago</span>
        </div>
      </header>
      <p dir="auto">A review prompt that caught three real bugs in our last release.</p>
      <PromptBoard />
    </article>
  )
}

function ThemeAndLanguage() {
  const { pref, setPref } = useTheme()
  const { i18n } = useTranslation()
  const language = detectLanguage([i18n.language])
  return (
    <Row className="justify-between rounded-bubble border border-line bg-panel p-3">
      <ToggleGroup
        aria-label="Theme"
        value={[pref]}
        onValueChange={(v) => v[0] && setPref(v[0] as ThemePref)}
      >
        {(['system', 'light', 'dark'] as const).map((t) => (
          <ToggleGroupItem key={t} value={t}>
            {t[0].toUpperCase() + t.slice(1)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ToggleGroup
        aria-label="Language"
        value={[language]}
        onValueChange={(v) => v[0] && void setLanguage(v[0] as Lang)}
      >
        <ToggleGroupItem value="en">English</ToggleGroupItem>
        <ToggleGroupItem value="he">עברית</ToggleGroupItem>
      </ToggleGroup>
    </Row>
  )
}

function ModelCombobox() {
  const [open, setOpen] = useState(false)
  const [model, setModel] = useState('Claude Sonnet')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="secondary" role="combobox" aria-expanded={open} className="w-56 justify-between" />}
      >
        <span dir="ltr">{model}</span>
        <ChevronsUpDownIcon />
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search models" />
          <CommandList>
            <CommandEmpty>No model found.</CommandEmpty>
            <CommandGroup>
              {MODELS.map((m) => (
                <CommandItem
                  key={m}
                  value={m}
                  data-checked={m === model}
                  onSelect={() => {
                    setModel(m)
                    setOpen(false)
                  }}
                >
                  <span dir="ltr">{m}</span>
                  {m === model ? <CheckIcon /> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function Buttons() {
  return (
    <div className="flex flex-col gap-3">
      <Row>
        <Button>Open live app</Button>
        <Button variant="accent">Post</Button>
        <Button variant="secondary">Cancel</Button>
        <Button variant="text">Mark all as read</Button>
        <Button variant="ghost">Skip</Button>
        <Button variant="destructive">Delete post</Button>
      </Row>
      <Row>
        <Button disabled>Post</Button>
        <Button variant="secondary" disabled>
          Cancel
        </Button>
        <Button variant="ghost" disabled>
          Skip
        </Button>
        <Button variant="destructive" disabled>
          Delete post
        </Button>
      </Row>
      <Row>
        <Button size="sm">
          <PlusIcon /> Small
        </Button>
        <Button size="lg">Large</Button>
        <Button size="icon" variant="secondary" aria-label="Add">
          <PlusIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Delete">
          <TrashIcon />
        </Button>
        <Button className="outline-2 outline-offset-2 outline-focus">Focus ring (forced)</Button>
      </Row>
      <p className="text-sm text-muted-foreground">Press Tab to see the live focus ring on any control.</p>
    </div>
  )
}

function Overlays() {
  const [confirmDanger, setConfirmDanger] = useState(false)
  const [confirmDefault, setConfirmDefault] = useState(false)
  const { open } = useOverlay()
  return (
    <Row>
      <Button variant="secondary" onClick={() => open({ view: 'compose' })}>
        History overlay
      </Button>
      <Dialog>
        <DialogTrigger render={<Button variant="secondary" />}>Dialog</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit caption</DialogTitle>
            <DialogDescription>Dialogs are 6 px radius with one subtle shadow.</DialogDescription>
          </DialogHeader>
          <Textarea dir="auto" defaultValue="A review prompt that caught three real bugs." />
          <DialogFooter showCloseButton>
            <Button>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet>
        <SheetTrigger render={<Button variant="secondary" />}>Sheet</SheetTrigger>
        <SheetContent side="end">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Slides in from the end edge and mirrors in RTL.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>

      <Drawer>
        <DrawerTrigger render={<Button variant="secondary" />}>Drawer</DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Share prompt</DrawerTitle>
            <DrawerDescription>A bottom drawer for phones.</DrawerDescription>
          </DrawerHeader>
          <DrawerFooter>
            <Button>Copy link</Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Button variant="destructive" onClick={() => setConfirmDanger(true)}>
        Confirm (danger)
      </Button>
      <Button variant="secondary" onClick={() => setConfirmDefault(true)}>
        Confirm (default)
      </Button>
      <ConfirmDialog
        open={confirmDanger}
        onOpenChange={setConfirmDanger}
        title="Delete this post?"
        body="Its likes and comments go with it. This can't be undone."
        confirmLabel="Delete post"
        tone="danger"
        onConfirm={() => void toast('Post deleted')}
      />
      <ConfirmDialog
        open={confirmDefault}
        onOpenChange={setConfirmDefault}
        title="Send friend request?"
        confirmLabel="Send request"
        onConfirm={() => void toast.success('Request sent')}
      />
    </Row>
  )
}

function Gallery() {
  return (
    <div className="flex flex-col gap-8">
      <Section title="Buttons">
        <Buttons />
      </Section>

      <Section title="Inputs">
        <div className="grid max-w-md gap-3">
          <Input placeholder="Repository URL" dir="ltr" />
          <Input defaultValue="not a url" aria-invalid dir="ltr" aria-describedby="url-error" />
          <p id="url-error" className="text-sm text-danger">
            That doesn&apos;t look like a GitHub URL. Paste a link like github.com/owner/repo.
          </p>
          <Input placeholder="Disabled" disabled />
          <Textarea placeholder="Write a caption" dir="auto" />
        </div>
      </Section>

      <Section title="Overlays">
        <Overlays />
      </Section>

      <Section title="Menus and pickers">
        <Row>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" />}>Menu</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Post</DropdownMenuLabel>
                <DropdownMenuItem>Edit</DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Share</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem>Copy link</DropdownMenuItem>
                    <DropdownMenuItem>Send to a friend</DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Select
            defaultValue="claude"
            items={[
              { value: 'claude', label: 'Claude' },
              { value: 'gpt', label: 'GPT' },
              { value: 'gemini', label: 'Gemini' },
            ]}
          >
            <SelectTrigger className="w-44" aria-label="Model family">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="claude">Claude</SelectItem>
              <SelectItem value="gpt">GPT</SelectItem>
              <SelectItem value="gemini">Gemini</SelectItem>
            </SelectContent>
          </Select>

          <ModelCombobox />
        </Row>
      </Section>

      <Section title="Tabs and toggle group (pills)">
        <Tabs defaultValue="friends">
          <TabsList>
            <TabsTrigger value="friends">Friends</TabsTrigger>
            <TabsTrigger value="everyone">Everyone</TabsTrigger>
            <TabsTrigger value="mine">Mine</TabsTrigger>
          </TabsList>
          <TabsContent value="friends">Posts from your friends.</TabsContent>
          <TabsContent value="everyone">Posts from the whole course.</TabsContent>
          <TabsContent value="mine">Your own posts.</TabsContent>
        </Tabs>
        <ToggleGroup aria-label="Post type" defaultValue={['prompt']}>
          <ToggleGroupItem value="prompt">Prompt</ToggleGroupItem>
          <ToggleGroupItem value="project">Project</ToggleGroupItem>
          <ToggleGroupItem value="video">Video</ToggleGroupItem>
        </ToggleGroup>
      </Section>

      <Section title="Small hit areas (44px)">
        <Row>
          <ToggleGroup aria-label="Small toggles" size="sm" defaultValue={['a']}>
            <ToggleGroupItem value="a">Chip one</ToggleGroupItem>
            <ToggleGroupItem value="b">Chip two</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup aria-label="Small outline toggles" size="sm" variant="outline" defaultValue={['a']}>
            <ToggleGroupItem value="a">Outline one</ToggleGroupItem>
            <ToggleGroupItem value="b">Outline two</ToggleGroupItem>
          </ToggleGroup>
        </Row>
        <div className="grid max-w-md gap-3">
          <InputGroup>
            <InputGroupInput aria-label="Search with extra small button" placeholder="Search" />
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="xs">Go</InputGroupButton>
              <InputGroupButton size="icon-xs" aria-label="Clear (xs)">
                <TrashIcon />
              </InputGroupButton>
              <InputGroupButton size="icon-sm" aria-label="Add (sm)">
                <PlusIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </div>
      </Section>

      <Section title="Badges, switch, tooltip, skeleton">
        <Row>
          <Badge variant="brand">3</Badge>
          <Badge variant="brand">New</Badge>
          <Badge>Draft</Badge>
          <Badge variant="outline">TypeScript</Badge>
          <Badge variant="danger">Failed</Badge>
        </Row>
        <Row>
          <label className="flex min-h-11 items-center gap-2">
            <Switch defaultChecked /> Notify me
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <Switch /> Dark mode
          </label>
          <label className="flex min-h-11 items-center gap-2 opacity-60">
            <Switch disabled /> Disabled
          </label>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" />}>Hover or focus me</TooltipTrigger>
            <TooltipContent>Copies the prompt to your clipboard</TooltipContent>
          </Tooltip>
        </Row>
        <div className="flex max-w-md flex-col gap-2 rounded-bubble bg-panel p-3.5">
          <Row>
            <Skeleton className="size-8 rounded-pill" />
            <Skeleton className="h-4 w-40" />
          </Row>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </Section>

      <Section title="Scroll area">
        <ScrollArea className="h-32 max-w-md rounded-bubble border border-line bg-panel">
          <ul className="flex flex-col gap-2 p-3">
            {Array.from({ length: 14 }, (_, i) => (
              <li key={i} dir="ltr" className="font-mono text-sm">
                src/features/post-card/PostCard.tsx:{i + 10}
              </li>
            ))}
          </ul>
        </ScrollArea>
      </Section>

      <Section title="Toasts">
        <Row>
          <Button variant="secondary" onClick={() => toast.success('Posted')}>
            Success toast
          </Button>
          <Button variant="secondary" onClick={() => toast.error('Could not reach GitHub. Try again in a minute.')}>
            Error toast
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast('A new version is ready', {
                closeButton: true,
                duration: Infinity,
                action: { label: 'Reload', onClick: () => {} },
              })
            }
          >
            Action toast
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast('Saved', {
                closeButton: true,
                duration: Infinity,
                action: { label: 'OK', onClick: () => {} },
              })
            }
          >
            Short action toast
          </Button>
        </Row>
      </Section>

      <Section title="Avatar plates">
        <Row>
          {([20, 38, 44, 76] as const).map((size) => (
            <Avatar key={size} name="Maya Rosen" handle="maya-rosen" size={size} />
          ))}
          {([20, 38, 44, 76] as const).map((size) => (
            <Avatar key={size} name="Dana Levi" handle="dana-levi" size={size} variant="ink" />
          ))}
          {(['omar-haddad', 'yael-cohen', 'dana-levi'] as const).map((handle) => (
            <Avatar key={handle} name={handle.replace('-', ' ')} handle={handle} size={44} />
          ))}
          <Avatar name="יעל כהן" handle="yael-cohen" size={44} />
          <Avatar name="Photo avatar" size={76} src="/favicon.svg" />
        </Row>
      </Section>

      <Section title="Prompt board in a post">
        <div className="max-w-md">
          <SamplePost />
        </div>
      </Section>
    </div>
  )
}

export default function UiGallery() {
  return (
    <TooltipProvider>
      <main className="mx-auto flex max-w-4xl flex-col gap-8 bg-bg p-4 pb-16 text-ink">
        <h1 className="text-3xl font-extrabold">UI gallery</h1>
        <ThemeAndLanguage />
        <Gallery />

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">Dark panel (always dark)</h2>
          <div className="dark flex flex-col gap-4 rounded-bubble bg-bg p-4 text-ink">
            <Buttons />
            <Row>
              <Badge variant="brand">3</Badge>
              <ToggleGroup aria-label="Post type (dark)" defaultValue={['prompt']}>
                <ToggleGroupItem value="prompt">Prompt</ToggleGroupItem>
                <ToggleGroupItem value="project">Project</ToggleGroupItem>
              </ToggleGroup>
              <Avatar name="Maya Rosen" handle="maya-rosen" />
            </Row>
            <SamplePost />
          </div>
        </section>
      </main>
    </TooltipProvider>
  )
}
