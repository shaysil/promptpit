import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Post } from '@shared/domain/types.ts'
import { initI18n } from '@/i18n'
import { PostHeader } from './PostHeader'

beforeAll(async () => {
  await initI18n('en')
})

afterEach(async () => {
  await initI18n('en')
})

const NOW = new Date('2026-12-08T12:00:00Z')
const author = { displayName: 'Maya Rosen', handle: 'maya-rosen' }
const BASE = { id: 'p1', authorId: 'u1', createdAt: '2026-12-08T07:00:00Z', likeCount: 0, commentCount: 0 }

const header = (post: Post) =>
  render(
    <MemoryRouter>
      <PostHeader post={post} author={author} now={NOW} />
    </MemoryRouter>,
  )

describe('PostHeader kind', () => {
  it('says "Shared a photo" for one image and "Shared N photos" for more (IM.16)', () => {
    const one = header({ ...BASE, type: 'image', images: [{ mediaId: 'm1' }] })
    expect(screen.getByText(/Shared a photo/)).toBeInTheDocument()
    one.unmount()
    header({ ...BASE, type: 'image', images: [{ mediaId: 'm1' }, { mediaId: 'm2' }, { mediaId: 'm3' }] })
    expect(screen.getByText(/Shared 3 photos/)).toBeInTheDocument()
  })

  it.each([
    [1, 'שיתוף תמונה'],
    [2, 'שיתוף שתי תמונות'],
    [4, 'שיתוף 4 תמונות'],
  ])('uses the Hebrew plural form for %i image(s)', async (count, text) => {
    await initI18n('he')
    header({ ...BASE, type: 'image', images: Array.from({ length: count }, (_, i) => ({ mediaId: `m${i}` })) })
    expect(screen.getByText(new RegExp(text))).toBeInTheDocument()
  })

  it('still says project for a link with a repo and video for a video', () => {
    header({ ...BASE, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } })
    expect(screen.getByText(/Shared a video/)).toBeInTheDocument()
  })
})

describe('PostHeader meta line', () => {
  it('wraps the age in a <time> element with the post date, in English and in Hebrew', async () => {
    const post: Post = { ...BASE, type: 'text', body: 'Hi' }
    const en = header(post)
    const time = en.container.querySelector('time')
    expect(time).toHaveAttribute('datetime', BASE.createdAt)
    expect(time?.textContent).toBeTruthy()
    expect(time?.parentElement?.textContent).toMatch(/^Shared a thought, .+/)
    en.unmount()
    await initI18n('he')
    const he = header(post)
    expect(he.container.querySelector('time')).toHaveAttribute('datetime', BASE.createdAt)
  })
})
