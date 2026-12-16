// Syntax highlighting for the code viewer (SPEC §6.5.4): Shiki's fine-grained core with the JavaScript regex engine (no
// WASM). This module, the engine, the two themes and each language are loaded only when a file is shown (FileView imports
// it lazily), so none of it is in the main bundle. The market (MK.10) adds `highlightCode(code, lang, theme)` here.
import type { HighlighterCore, LanguageRegistration, ShikiTransformer } from 'shiki/core'

export type ViewerLanguage = 'ts' | 'tsx' | 'js' | 'jsx' | 'json' | 'css' | 'html' | 'md' | 'py' | 'sh' | 'yaml'

/** What a Code post can be coloured as (MK-spec §1): the viewer's languages and a few more, each loaded only when used. */
export type CodeGrammar = ViewerLanguage | 'sql' | 'go' | 'rust' | 'java' | 'c' | 'cpp' | 'csharp' | 'php' | 'ruby'

const EXTENSIONS: Record<string, ViewerLanguage> = {
  ts: 'ts',
  mts: 'ts',
  cts: 'ts',
  tsx: 'tsx',
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  jsx: 'jsx',
  json: 'json',
  css: 'css',
  html: 'html',
  htm: 'html',
  md: 'md',
  markdown: 'md',
  py: 'py',
  sh: 'sh',
  bash: 'sh',
  yaml: 'yaml',
  yml: 'yaml',
}

type LangModule = Promise<{ default: LanguageRegistration[] }>

/** Shiki's grammar for each language, and the name it is registered under. */
const GRAMMARS: Record<CodeGrammar, { name: string; load: () => LangModule }> = {
  ts: { name: 'typescript', load: () => import('shiki/langs/typescript.mjs') },
  tsx: { name: 'tsx', load: () => import('shiki/langs/tsx.mjs') },
  js: { name: 'javascript', load: () => import('shiki/langs/javascript.mjs') },
  jsx: { name: 'jsx', load: () => import('shiki/langs/jsx.mjs') },
  json: { name: 'json', load: () => import('shiki/langs/json.mjs') },
  css: { name: 'css', load: () => import('shiki/langs/css.mjs') },
  html: { name: 'html', load: () => import('shiki/langs/html.mjs') },
  md: { name: 'markdown', load: () => import('shiki/langs/markdown.mjs') },
  py: { name: 'python', load: () => import('shiki/langs/python.mjs') },
  sh: { name: 'shellscript', load: () => import('shiki/langs/shellscript.mjs') },
  yaml: { name: 'yaml', load: () => import('shiki/langs/yaml.mjs') },
  sql: { name: 'sql', load: () => import('shiki/langs/sql.mjs') },
  go: { name: 'go', load: () => import('shiki/langs/go.mjs') },
  rust: { name: 'rust', load: () => import('shiki/langs/rust.mjs') },
  java: { name: 'java', load: () => import('shiki/langs/java.mjs') },
  c: { name: 'c', load: () => import('shiki/langs/c.mjs') },
  cpp: { name: 'cpp', load: () => import('shiki/langs/cpp.mjs') },
  csharp: { name: 'csharp', load: () => import('shiki/langs/csharp.mjs') },
  php: { name: 'php', load: () => import('shiki/langs/php.mjs') },
  ruby: { name: 'ruby', load: () => import('shiki/langs/ruby.mjs') },
}

/** Longer files are shown as plain text: tokenizing them would hold the main thread for seconds. */
export const HIGHLIGHT_MAX_CHARS = 200_000

/** The viewer language of a file, from its extension (the last segment's); `null` when it has none we highlight. */
export function languageFor(path: string): ViewerLanguage | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  return EXTENSIONS[name.slice(dot + 1).toLowerCase()] ?? null
}

let highlighter: Promise<HighlighterCore> | null = null

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ])
    return createHighlighterCore({
      themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
      langs: [],
      // `forgiving`: a pattern the JS engine cannot run leaves that token plain instead of failing the file.
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })
  })().catch((error: unknown) => {
    highlighter = null
    throw error
  })
  return highlighter
}

const loaded = new Map<CodeGrammar, Promise<void>>()

/** Words, a string, a number, punctuation and a comment: enough to compile the patterns most lines use. */
const WARM_UP = 'const a = { b: "c", d: 1 } // e\nexport default a'

function loadLanguage(core: HighlighterCore, lang: CodeGrammar): Promise<void> {
  let done = loaded.get(lang)
  if (!done) {
    done = GRAMMARS[lang]
      .load()
      .then(async (module) => {
        await core.loadLanguage(...module.default)
        // The JavaScript engine compiles each grammar pattern on first use. On a slow or busy device that first line can
        // pass Shiki's 500 ms per-line limit, and the rest of the line is then one plain token. One small warm-up line with
        // no limit (0) compiles the common patterns, so the file's own lines keep the limit and still get their colours.
        core.codeToTokensBase(WARM_UP, { lang: GRAMMARS[lang].name, tokenizeTimeLimit: 0 })
      })
      .catch((error: unknown) => {
        loaded.delete(lang)
        throw error
      })
    loaded.set(lang, done)
  }
  return done
}

/**
 * The code sits on the viewer's own surface (`--panel`) in both themes, not on the theme's background. Shiki's
 * `tabindex="0"` stays, so a keyboard can scroll a wide block (§10.1).
 */
const panelBackground: ShikiTransformer = {
  pre(node) {
    const style = typeof node.properties.style === 'string' ? node.properties.style : ''
    node.properties.style = `${style.replace(/background-color:[^;]*;?/, '')};background-color:var(--panel)`.replace(/^;/, '')
  },
}

/**
 * Two colours of Shiki's GitHub themes miss 4.5:1 on the `--panel` surface (§10.1): the light orange (3.5:1 on white)
 * and the dark grey of comments (3.6:1 on the dark panel). They are swapped for the nearest colour that passes. These are
 * the theme's own colours, not design tokens, so the hex values stay here with the highlighter.
 */
export const CONTRAST_FIXES: Record<'light' | 'dark', Record<string, string>> = {
  light: { '#e36209': '#c24e00' },
  dark: { '#6a737d': '#8b949e' },
}

function contrastFix(theme: 'light' | 'dark'): ShikiTransformer {
  const fixes = CONTRAST_FIXES[theme]
  return {
    span(node) {
      const style = typeof node.properties.style === 'string' ? node.properties.style : ''
      const fixed = style.replace(/(^|;)\s*color:\s*(#[0-9a-f]{6})/gi, (match, lead: string, color: string) => (fixes[color.toLowerCase()] ? `${lead}color:${fixes[color.toLowerCase()]}` : match))
      if (fixed !== style) node.properties.style = fixed
    },
  }
}

/**
 * The code as Shiki HTML: `<pre class="shiki ..."><code>` with one `<span class="line">` per line (the viewer numbers
 * them with CSS). No grammar, or a very long text, is plain text in the same markup. Shiki escapes the code, so the HTML
 * holds no markup from the code. A final newline ends the last line; it is not an empty line of its own (as on GitHub).
 */
export async function highlightCode(code: string, grammar: CodeGrammar | null, theme: 'light' | 'dark'): Promise<string> {
  const core = await getHighlighter()
  const language = code.length > HIGHLIGHT_MAX_CHARS ? null : grammar
  if (language) await loadLanguage(core, language)
  return core.codeToHtml(code.replace(/\r?\n$/, ''), {
    lang: language ? GRAMMARS[language].name : 'text',
    theme: theme === 'dark' ? 'github-dark' : 'github-light',
    transformers: [panelBackground, contrastFix(theme)],
  })
}

/** A file of the viewer as Shiki HTML: `highlightCode` with the language from the path. */
export function highlight(code: string, path: string, theme: 'light' | 'dark'): Promise<string> {
  return highlightCode(code, languageFor(path), theme)
}
