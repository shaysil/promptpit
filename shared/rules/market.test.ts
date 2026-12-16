import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Post, RepoRef } from '../domain/types.ts'
import { searchKey } from './mentions.ts'
import {
  LISTING_CATEGORIES,
  type ListablePost,
  MARKET,
  RATE_MARKET,
  bayesScore,
  canTemplateCategory,
  escapeLike,
  isListable,
  marketSearchText,
  normalizeTag,
  normalizeTags,
  previewOf,
  primaryActionFor,
  ratingDisplay,
  templateRepoOf,
} from './market.ts'

const repo: RepoRef = { owner: 'maya', name: 'kit', url: 'https://github.com/maya/kit' }

describe('constants', () => {
  it('lists the 8 categories in order', () => {
    expect(LISTING_CATEGORIES).toEqual([
      'prompts',
      'prompt_packs',
      'agent_skills',
      'claude_md',
      'code_snippets',
      'ui_components',
      'templates',
      'scripts_tools',
    ])
  })

  it('pins the MK limits', () => {
    expect(MARKET).toMatchObject({
      titleMax: 80,
      tagsMax: 5,
      tagMax: 24,
      notesMax: 2000,
      reviewMax: 1000,
      codeMax: 20000,
      languageMax: 30,
      ratingsForAverage: 3,
      bayesPrior: 3.5,
      bayesWeight: 3,
      popularDays: 30,
      popularMax: 3,
      pageSize: 10,
      ratingsPageSize: 20,
      tagSuggestMax: 8,
      qMax: 100,
      searchDebounceMs: 300,
      previewLines: 3,
      previewMax: 300,
    })
  })

  it('takes fuzzy from MK.1 (pg_trgm extracts Hebrew trigrams locally)', () => {
    expect(MARKET.fuzzy).toBe(true)
  })

  it('pins the rate limits', () => {
    expect(RATE_MARKET).toEqual({
      listings: { max: 10, windowMin: 10 },
      ratings: { max: 30, windowMin: 10 },
      uses: { max: 60, windowMin: 1 },
    })
  })
})

describe('isListable', () => {
  it('refuses text, video and image posts', () => {
    expect(isListable({ type: 'text' })).toBe(false)
    expect(isListable({ type: 'video' })).toBe(false)
    expect(isListable({ type: 'image' })).toBe(false)
  })

  it('accepts prompt and code posts, with or without a repo', () => {
    expect(isListable({ type: 'prompt' })).toBe(true)
    expect(isListable({ type: 'prompt', repo })).toBe(true)
    expect(isListable({ type: 'code' })).toBe(true)
  })

  it('narrows a real Post so a link keeps its type and feeds primaryActionFor (checked by tsc)', () => {
    const post: Post = {
      id: 'p1',
      authorId: 'u1',
      createdAt: '2026-12-16T00:00:00.000Z',
      likeCount: 0,
      commentCount: 0,
      type: 'link',
      url: repo.url,
      repo,
    }
    if (!isListable(post)) throw new Error('expected a listable post')
    if (post.type === 'link') expect(post.repo.name).toBe('kit')
    expect(primaryActionFor(post, true)).toBe('use_template')
  })

  it('accepts a link post only with a repo', () => {
    expect(isListable({ type: 'link' })).toBe(false)
    expect(isListable({ type: 'link', repo })).toBe(true)
  })
})

describe('primaryActionFor', () => {
  it('copies the prompt, even with a repo attached', () => {
    expect(primaryActionFor({ type: 'prompt' }, false)).toBe('copy_prompt')
    expect(primaryActionFor({ type: 'prompt', repo }, true)).toBe('copy_prompt')
  })

  it('copies the code', () => {
    expect(primaryActionFor({ type: 'code' }, false)).toBe('copy_code')
  })

  it('uses the template for a template repo, else opens GitHub', () => {
    expect(primaryActionFor({ type: 'link', repo }, true)).toBe('use_template')
    expect(primaryActionFor({ type: 'link', repo }, false)).toBe('open_github')
  })
})

describe('templateRepoOf', () => {
  it('is the repo of a link or prompt listing', () => {
    expect(templateRepoOf({ type: 'link', repo })).toEqual(repo)
    expect(templateRepoOf({ type: 'prompt', repo })).toEqual(repo)
  })

  it('is null without a repo and for code posts', () => {
    expect(templateRepoOf({ type: 'prompt' })).toBeNull()
    expect(templateRepoOf({ type: 'code' })).toBeNull()
    expect(templateRepoOf({ type: 'text' })).toBeNull()
  })
})

describe('normalizeTag', () => {
  it('trims and lower-cases', () => {
    expect(normalizeTag(' React ')).toBe('react')
  })

  it('strips niqqud', () => {
    expect(normalizeTag('שָׁלוֹם')).toBe('שלום')
  })

  it('turns spaces into hyphens', () => {
    expect(normalizeTag('Next JS')).toBe('next-js')
    expect(normalizeTag('a   b')).toBe('a-b')
  })

  it('strips invisible bidi marks', () => {
    expect(normalizeTag('\u200Fשלום')).toBe('שלום')
    expect(normalizeTag('a\u200Eb')).toBe('ab')
  })

  it('folds accents', () => {
    expect(normalizeTag('Café')).toBe('cafe')
  })

  it('keeps digits and hyphens between words', () => {
    expect(normalizeTag('web-3')).toBe('web-3')
    expect(normalizeTag('gpt4')).toBe('gpt4')
  })

  it.each(['C#', 'node.js', '-a', 'a-', 'a--b', '', '   ', 'a_b', '😀'])('refuses %j', (raw) => {
    expect(normalizeTag(raw)).toBeNull()
  })

  it('accepts 24 characters and refuses 25', () => {
    expect(normalizeTag('a'.repeat(24))).toBe('a'.repeat(24))
    expect(normalizeTag('a'.repeat(25))).toBeNull()
  })
})

describe('normalizeTags', () => {
  it('drops duplicates after normalising, keeping first order', () => {
    expect(normalizeTags(['React', 'react', 'x'])).toEqual({ tags: ['react', 'x'], invalid: [] })
  })

  it('reports the entries that are not valid tags, as typed', () => {
    expect(normalizeTags(['ok', 'C#', 'node.js'])).toEqual({ tags: ['ok'], invalid: ['C#', 'node.js'] })
  })

  it('skips blank entries without reporting them', () => {
    expect(normalizeTags(['', '  ', 'a'])).toEqual({ tags: ['a'], invalid: [] })
  })

  it('folds niqqud so a Hebrew tag with and without points is one tag', () => {
    expect(normalizeTags(['שָׁלוֹם', 'שלום']).tags).toEqual(['שלום'])
  })
})

describe('marketSearchText', () => {
  it('lower-cases and strips niqqud', () => {
    const text = marketSearchText({ title: 'Hello WORLD', tags: ['react'], notes: 'שָׁלוֹם' })
    expect(text).toContain('hello world')
    expect(text).toContain('שלום')
    expect(text).not.toMatch(/\p{Mn}/u)
    expect(text).toBe(text.toLocaleLowerCase('en'))
  })

  it('includes every field and tolerates missing ones', () => {
    const text = marketSearchText({
      title: 'TitleX',
      tags: ['tag1', 'tag2'],
      notes: 'NOTES',
      caption: 'CAP',
      prompt: 'PROMPT',
      code: 'CODE',
    })
    for (const part of ['titlex', 'tag1', 'tag2', 'notes', 'cap', 'prompt', 'code']) expect(text).toContain(part)
    expect(marketSearchText({ title: 'Only', tags: [] })).toContain('only')
  })

  it('matches niqqud both ways and mixed-case English', () => {
    const plain = marketSearchText({ title: 'שלום עולם', tags: [] })
    const pointed = marketSearchText({ title: 'שָׁלוֹם עוֹלָם', tags: [] })
    expect(plain).toContain(searchKey('שָׁלוֹם'))
    expect(pointed).toContain(searchKey('שלום'))
    expect(marketSearchText({ title: 'react hooks', tags: [] })).toContain(searchKey('ReAcT'))
  })

  it('keeps title and tags ahead of the body', () => {
    const text = marketSearchText({ title: 'aaa', tags: ['bbb'], caption: 'ccc', code: 'ddd' })
    expect(text.indexOf('aaa')).toBeLessThan(text.indexOf('bbb'))
    expect(text.indexOf('bbb')).toBeLessThan(text.indexOf('ccc'))
    expect(text.indexOf('ccc')).toBeLessThan(text.indexOf('ddd'))
  })

  it('does not index mention ids', () => {
    const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV'
    expect(marketSearchText({ title: 't', tags: [], caption: `hi <@${id}> there` }).toLowerCase()).not.toContain(
      id.toLowerCase(),
    )
  })
})

describe('escapeLike', () => {
  it('escapes backslash, percent and underscore', () => {
    expect(escapeLike('50%_\\')).toBe('50\\%\\_\\\\')
  })

  it('leaves other text alone', () => {
    expect(escapeLike('שלום abc')).toBe('שלום abc')
  })
})

describe('bayesScore', () => {
  it('starts at the prior', () => {
    expect(bayesScore(0, 0)).toBe(3.5)
  })

  it('pulls one 5-star rating toward the prior', () => {
    expect(bayesScore(1, 5)).toBe(3.875)
  })

  it('ranks 20 ratings averaging 4.5 above one 5-star rating', () => {
    expect(bayesScore(20, 90)).toBeGreaterThan(bayesScore(1, 5))
  })

  it('puts a low average below the prior', () => {
    expect(bayesScore(3, 6)).toBeLessThan(3.5)
  })
})

describe('ratingDisplay', () => {
  it('shows New with the count under 3 ratings', () => {
    expect(ratingDisplay(0, 0)).toEqual({ kind: 'new', count: 0 })
    expect(ratingDisplay(2, 10)).toEqual({ kind: 'new', count: 2 })
  })

  it('shows the average to one decimal from 3 ratings', () => {
    expect(ratingDisplay(3, 14)).toEqual({ kind: 'average', average: 4.7, count: 3 })
    expect(ratingDisplay(3, 13)).toEqual({ kind: 'average', average: 4.3, count: 3 })
  })

  it('rounds a half up', () => {
    expect(ratingDisplay(20, 89)).toEqual({ kind: 'average', average: 4.5, count: 20 })
  })
})

describe('canTemplateCategory', () => {
  it('allows Templates only for a template repo', () => {
    expect(canTemplateCategory(true)).toBe(true)
    expect(canTemplateCategory(false)).toBe(false)
    expect(canTemplateCategory(undefined)).toBe(false)
  })
})

describe('previewOf', () => {
  it('keeps the first 3 lines', () => {
    expect(previewOf('a\nb\nc\nd\ne')).toBe('a\nb\nc')
  })

  it('reads CRLF and keeps the indentation', () => {
    expect(previewOf('if (x) {\r\n\treturn 1\r\n}\r\nmore')).toBe('if (x) {\n\treturn 1\n}')
  })

  it('skips leading blank lines', () => {
    expect(previewOf('\n\n  a\nb')).toBe('  a\nb')
  })

  it('is empty for blank text', () => {
    expect(previewOf('')).toBe('')
    expect(previewOf('  \n\n')).toBe('')
  })

  it('cuts at 300 code points without splitting an emoji', () => {
    const out = previewOf('😀'.repeat(400))
    expect(Array.from(out)).toHaveLength(300)
    expect(out).toBe('😀'.repeat(300))
  })

  it('leaves a short text whole', () => {
    expect(previewOf('one line')).toBe('one line')
  })
})

describe('ListablePost is the real Post type (MK.3)', () => {
  const base = { id: 'p1', authorId: 'u1', createdAt: '2026-12-16T00:00:00.000Z', likeCount: 0, commentCount: 0 }

  it('narrows a code post to its fields and feeds primaryActionFor (checked by tsc)', () => {
    const post: Post = { ...base, type: 'code', code: 'const a = 1', language: 'TypeScript' }
    expect(isListable(post)).toBe(true)
    if (!isListable(post)) throw new Error('expected a listable post')
    if (post.type === 'code') expect(post.code).toBe('const a = 1')
    expect(primaryActionFor(post, false)).toBe('copy_code')
  })

  it('narrows a prompt post to its prompt text', () => {
    const post: Post = { ...base, type: 'prompt', prompt: 'Write a haiku' }
    if (!isListable(post)) throw new Error('expected a listable post')
    if (post.type === 'prompt') expect(post.prompt).toBe('Write a haiku')
  })

  it('a text post is not listable and has no listable type', () => {
    const post: Post = { ...base, type: 'text' }
    expect(isListable(post)).toBe(false)
    expectTypeOf<ListablePost['type']>().toEqualTypeOf<'prompt' | 'code' | 'link'>()
    expectTypeOf<ListablePost>().toMatchTypeOf<Post>()
  })
})
