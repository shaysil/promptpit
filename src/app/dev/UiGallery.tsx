// Dev-only component gallery (route /dev/ui, wired in M1.4, only when import.meta.env.DEV).
// Section headings and demo labels here are literal English on purpose (SPEC §9 exception for
// dev tools); everything the shared components render themselves still goes through i18n.
import { useState, type ReactNode } from 'react'
import { ChevronsUpDownIcon, CheckIcon, PlusIcon, TrashIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { Avatar } from '@/components/Avatar'
import { PresenceDot } from '@/components/PresenceDot'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
import type { User } from '@/data/types'
import type { ThemePref } from '@/data/ui-prefs'
import { useOverlay } from '@/app/overlay'
import { SocialButtons } from '@/features/auth-ui/SocialButtons'
import { Field } from '@/features/composer/fields/Field'
import { ModelInput } from '@/features/composer/fields/ModelCombobox'
import { BlockField } from '@/features/composer/fields/PromptFields'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { useTheme } from '@/design/theme'
import { detectLanguage, setLanguage, type Lang } from '@/i18n'
import { cn } from '@/lib/utils'
import {
  AvatarGrid,
  FontSpecimens,
  PostCardReference,
  PostPiecesReference,
  TokenSwatches,
} from './CommunityReference'
import { PitReference } from './PitReference'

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

const DEMO_MAYA: User = { id: 'demo-maya', handle: 'maya-rosen', displayName: 'Maya Rosen', role: 'member', locale: 'en', createdAt: '2026-01-01T00:00:00.000Z' }
const DEMO_YAEL: User = { ...DEMO_MAYA, id: 'demo-yael', handle: 'yael-cohen', displayName: 'יעל כהן', locale: 'he' }

const MODELS = ['Claude Sonnet', 'Claude Opus', 'GPT-5', 'Gemini 3 Pro', 'Llama 4']

export function ThemeAndLanguage() {
  const { pref, setPref } = useTheme()
  const { i18n } = useTranslation()
  const language = detectLanguage([i18n.language])
  return (
    <Row className="justify-between rounded-card border border-line bg-panel p-3 shadow-card">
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

/** The composer's own pieces (SPEC §6.4.1): a labelled field, the model combobox, and the prompt and output block fields. */
function ComposerPieces() {
  const [link, setLink] = useState('https://github.com@evil.example/x')
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState('Explain this repository in three sentences.')
  const [output, setOutput] = useState('')
  return (
    <div className="grid max-w-xl gap-4">
      <Field label="Link" hint="Starts with https://">
        {(props) => <Input {...props} dir="ltr" placeholder="https://" />}
      </Field>
      <Field label="Link (with a message)" error="Enter a web address that starts with https://">
        {(props) => <Input {...props} dir="ltr" value={link} onChange={(event) => setLink(event.target.value)} />}
      </Field>
      <ModelInput value={model} onChange={setModel} onBlur={() => undefined} used={['Custom model', 'מודל פנימי']} />
      <BlockField
        tone="prompt"
        dir="ltr"
        mono
        max={20000}
        label="Prompt"
        placeholder="The prompt itself"
        value={prompt}
        onChange={setPrompt}
        onBlur={() => undefined}
      />
      <BlockField
        tone="output"
        dir="auto"
        max={20000}
        label="Output (optional)"
        placeholder="What it produced. Markdown works."
        value={output}
        onChange={setOutput}
        onBlur={() => undefined}
      />
      <BlockField
        tone="prompt"
        dir="ltr"
        mono
        max={20000}
        label="Prompt (with a message)"
        placeholder=""
        value=""
        error="composer.error.promptRequired"
        onChange={() => undefined}
        onBlur={() => undefined}
      />
    </div>
  )
}

function Buttons() {
  return (
    <div className="flex flex-col gap-3">
      <Row>
        <Button>Open live app</Button>
        <Button>Post</Button>
        <Button variant="secondary">View code</Button>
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
            <DialogDescription>Dialogs are 16 px radius with the one dialog shadow.</DialogDescription>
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

/** The card primitive on the page colour: a plain panel, and the same card with a list inside. */
function CardsReference() {
  return (
    <div className="grid gap-3 rounded-card bg-page p-4 sm:grid-cols-2">
      <Card as="section" aria-label="Friend requests" className="p-3.5">
        <h3 className="text-label">Friend requests</h3>
        <p className="mt-1 text-meta text-muted">Card: --bg, 16 px radius, 1 px --line, --card-shadow.</p>
      </Card>
      <Card as="section" aria-label="People in your cohort" className="p-3.5">
        <h3 className="text-label">People in your cohort</h3>
        <ul className="mt-2 flex flex-col gap-2">
          {['Maya Rosen', 'Omar Haddad'].map((name) => (
            <li key={name} className="flex items-center gap-2.5">
              <Avatar name={name} size={38} decorative />
              <span className="text-label">{name}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

function Gallery() {
  return (
    <div className="flex flex-col gap-8">
      <Section title="Color tokens">
        <TokenSwatches />
      </Section>

      <Section title="Fonts and type scale">
        <FontSpecimens />
      </Section>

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

      <Section title="Sign-in providers">
        <Card className="grid max-w-md gap-4 p-3.5">
          <SocialButtons providers={['github', 'google']} pending={false} onPick={() => undefined} />
          <SocialButtons providers={['github', 'google']} pending onPick={() => undefined} />
          <SocialButtons providers={[]} loading pending={false} onPick={() => undefined} />
        </Card>
      </Section>

      <Section title="Composer pieces">
        <ComposerPieces />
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

      <Section title="Underlined tabs and chips">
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
        <Card className="flex max-w-md flex-col gap-2 p-3.5">
          <Row>
            <Skeleton className="size-8 rounded-pill" />
            <Skeleton className="h-4 w-40" />
          </Row>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </Card>
      </Section>

      <Section title="Scroll area">
        <ScrollArea className="h-32 max-w-md rounded-card border border-line bg-panel">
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

      <Section title="Avatars">
        <AvatarGrid />
      </Section>

      <Section title="Conversation avatars and presence dot">
        <Row>
          <ConversationAvatar row={{ kind: 'direct', avatars: [DEMO_MAYA] }} name="Maya Rosen" online />
          <ConversationAvatar row={{ kind: 'direct', avatars: [DEMO_MAYA] }} name="Maya Rosen" online={false} />
          <ConversationAvatar row={{ kind: 'group', avatars: [DEMO_MAYA, DEMO_YAEL] }} name="Project X" online={false} />
          <PresenceDot />
        </Row>
      </Section>

      <Section title="Pit, the mascot">
        <PitReference />
      </Section>

      <Section title="Post pieces: blocks, repo card, likers line">
        <PostPiecesReference />
      </Section>

      <Section title="Post card: one form, by type and state">
        <PostCardReference />
      </Section>

      <Section title="Cards">
        <CardsReference />
      </Section>
    </div>
  )
}

export default function UiGallery() {
  return (
    <TooltipProvider>
      <main className="mx-auto flex max-w-4xl flex-col gap-8 bg-page p-4 pb-16 text-ink">
        <h1 className="text-3xl font-extrabold">UI gallery</h1>
        <ThemeAndLanguage />
        <Gallery />

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">Dark panel (always dark)</h2>
          <div className="dark flex flex-col gap-4 rounded-card bg-page p-4 text-ink">
            <Buttons />
            <Row>
              <Badge variant="brand">3</Badge>
              <ToggleGroup aria-label="Post type (dark)" defaultValue={['prompt']}>
                <ToggleGroupItem value="prompt">Prompt</ToggleGroupItem>
                <ToggleGroupItem value="project">Project</ToggleGroupItem>
              </ToggleGroup>
              <Avatar name="Maya Rosen" handle="maya-rosen" />
            </Row>
          </div>
        </section>
      </main>
    </TooltipProvider>
  )
}
