import { describe, expect, it } from 'vitest'
import type { Post } from '../domain/types.ts'
import { liveTiles } from './feed.ts'

const now = new Date('2026-12-08T12:00:00.000Z')
const base = { authorId: 'a', likeCount: 0, commentCount: 0 }
const project = (id: string, daysAgo: number, name = id, liveUrl = `https://${name}.example`) =>
  ({
    ...base,
    id,
    type: 'link',
    url: `https://github.com/o/${name}`,
    repo: { owner: 'o', name, url: `https://github.com/o/${name}`, ...(liveUrl ? { liveUrl } : {}) },
    createdAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
  }) as Post
const ids = (posts: Post[], opts: { days?: number; max: number } = { days: 7, max: 10 }) =>
  liveTiles(posts, now, opts).map((tile) => tile.post.id)

describe('liveTiles', () => {
  it('drops posts older than the window, posts with no live URL and posts with no repo', () => {
    const text = { ...base, id: 't', type: 'text', createdAt: now.toISOString() } as Post
    const posts = [project('new', 1), project('edge', 7), project('old', 7.01), project('dead', 1, 'dead', ''), text]
    expect(ids(posts)).toEqual(['new', 'edge'])
  })

  it('keeps one tile per repo, the newest, whatever the case of the name', () => {
    expect(ids([project('first', 3, 'App'), project('again', 1, 'app'), project('other', 2)])).toEqual(['again', 'other'])
  })

  it('is newest first and capped', () => {
    const posts = Array.from({ length: 12 }, (_, i) => project(`p${i}`, (12 - i) / 10))
    expect(ids(posts)).toEqual(['p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'])
  })

  it('keeps any age with no `days` (profile use)', () => {
    expect(ids([project('ancient', 400)], { max: 10 })).toEqual(['ancient'])
  })
})
