// GitHub's language colours (https://github.com/github-linguist/linguist): data, like the GitHub logo, not design tokens
// (docs/design/NETWORK.md §9). They only ever colour the 10 px dot beside a language name, so no colour is read from
// the dot alone. A language not listed gets no colour; the dot then falls back to `--muted`.
const LANGUAGE_COLORS: Record<string, string> = {
  C: '#555555',
  'C#': '#178600',
  'C++': '#f34b7d',
  CSS: '#663399',
  Dart: '#00B4AB',
  Dockerfile: '#384d54',
  Elixir: '#6e4a7e',
  Go: '#00ADD8',
  Haskell: '#5e5086',
  HTML: '#e34c26',
  Java: '#b07219',
  JavaScript: '#f1e05a',
  Jupyter: '#DA5B0B',
  'Jupyter Notebook': '#DA5B0B',
  Kotlin: '#A97BFF',
  Lua: '#000080',
  MDX: '#fcb32c',
  PHP: '#4F5D95',
  Python: '#3572A5',
  Ruby: '#701516',
  Rust: '#dea584',
  Scala: '#c22d40',
  Shell: '#89e051',
  Svelte: '#ff3e00',
  Swift: '#F05138',
  TypeScript: '#3178c6',
  Vue: '#41b883',
  Zig: '#ec915c',
}

export function languageColor(language: string): string | undefined {
  return Object.hasOwn(LANGUAGE_COLORS, language) ? LANGUAGE_COLORS[language] : undefined
}
