// The Pit Board colour tokens that Show and Tell removed (SPEC §7.1): --signal, --signal-foreground, --plate and
// --plate-foreground, with their Tailwind colours (--color-signal, bg-signal, text-plate-foreground, `@apply bg-signal`).
// One pattern, used by src/architecture.test.ts (source files) and scripts/design-tokens.test.ts (stylesheets).
// The Pit Board radius aliases (MR.1 stop-gaps, deleted in MR.2) are radii, not colours, so this pattern ignores them; `AbortSignal` and `controller.signal` are unrelated.
// String.raw keeps `\b` a regex word boundary (in a plain template literal it is a backspace).
export const REMOVED_COLOUR_TOKEN =
  /--(?:color-)?(?:signal|plate)(?:-foreground)?\b|\b(?:bg|text|border|ring|fill|stroke|outline|from|via|to|decoration|divide|caret|accent|shadow)-(?:signal|plate)(?:-foreground)?\b/
