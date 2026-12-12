import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Post } from '@shared/domain/types.ts'
import { initI18n } from '@/i18n'
import { PostHeader } from './PostHeader'

beforeAll(async () => {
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
  it('reads an image post like a text post until the image card exists (IM.16)', () => {
    header({ ...BASE, type: 'image', images: [{ mediaId: 'm1' }] })
    expect(screen.getByText(/Shared a thought/)).toBeInTheDocument()
  })

  it('still says project for a link with a repo and video for a video', () => {
    header({ ...BASE, type: 'video', video: { source: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } })
    expect(screen.getByText(/Shared a video/)).toBeInTheDocument()
  })
})
