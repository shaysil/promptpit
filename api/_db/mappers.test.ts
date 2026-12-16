import { describe, expect, it } from 'vitest'
import { newPostInputSchema } from '../../shared/domain/schemas.ts'
import type { NewPostInput } from '../../shared/domain/types.ts'
import {
  postRow,
  toComment,
  toConversation,
  toFriendRequest,
  toListing,
  toListingRating,
  toListingSave,
  toListingSummary,
  toListingUse,
  toMedia,
  toMember,
  toMessage,
  toNotification,
  toPost,
  toPostImageView,
  toUser,
} from './mappers.ts'
import type {
  ConversationMemberRow,
  ConversationRow,
  ListingRatingRow,
  ListingRow,
  ListingSaveRow,
  ListingUseRow,
  MediaRow,   MessageRow,
  PostImageRow,
  PostRow,
  ProfileRow,
  UserRow,
} from './schema.ts'

const T0 = new Date('2026-12-01T10:00:00.000Z')
const T1 = new Date('2026-12-02T11:30:00.000Z')

const userRow = (over: Partial<UserRow> = {}): UserRow => ({
  id: 'u1',
  name: 'Maya Rosen',
  email: 'maya@example.com',
  emailVerified: false,
  image: null,
  createdAt: T0,
  updatedAt: T0,
  role: null,
  banned: false,
  banReason: null,
  banExpires: null,
  ...over,
})
const profileRow = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  userId: 'u1',
  handle: 'maya',
  bio: null,
  githubUsername: null,
  website: null,
  locale: 'en',
  showOnline: true,
  onboardedAt: null,
  avatarMediaId: null,
  isSeed: false,
  ...over,
})

describe('toUser', () => {
  it('maps the role: "admin" is admin, null and anything else is member', () => {
    expect(toUser(userRow({ role: 'admin', emailVerified: true }), profileRow()).role).toBe('admin')
    // an admin whose email is not verified is shown as a member (SEC.1)
    expect(toUser(userRow({ role: 'admin', emailVerified: false }), profileRow()).role).toBe('member')
    expect(toUser(userRow({ role: null }), profileRow()).role).toBe('member')
    expect(toUser(userRow({ role: 'user' }), profileRow()).role).toBe('member')
    expect(toUser(userRow({ role: 'Admin' }), profileRow()).role).toBe('member')
    // Better Auth's admin plugin can store several roles, comma-separated.
    expect(toUser(userRow({ role: 'user,admin', emailVerified: true }), profileRow()).role).toBe('admin')
    expect(toUser(userRow({ role: 'admin, user', emailVerified: true }), profileRow()).role).toBe('admin')
    expect(toUser(userRow({ role: 'administrator,user' }), profileRow()).role).toBe('member')
  })

  it('never exposes the email or other account fields', () => {
    const user = toUser(userRow(), profileRow({ bio: 'hi', githubUsername: 'octocat', locale: 'he' }))
    expect(user).toEqual({
      id: 'u1',
      handle: 'maya',
      displayName: 'Maya Rosen',
      role: 'member',
      bio: 'hi',
      githubUsername: 'octocat',
      locale: 'he',
      createdAt: T0.toISOString(),
    })
    expect(JSON.stringify(user)).not.toContain('maya@example.com')
  })

  it('leaves out unset optional fields', () => {
    const user = toUser(userRow(), profileRow({ bio: '' }))
    expect(user).not.toHaveProperty('bio')
    expect(user).not.toHaveProperty('githubUsername')
    expect(user).not.toHaveProperty('website')
  })
})

describe('postRow and toPost', () => {
  const inputs: Record<string, NewPostInput> = {
    text: { type: 'text', caption: 'Hello' },
    video: { type: 'video', caption: 'Watch', video: { source: 'youtube', id: 'jNQXAC9IVRw', url: 'https://youtu.be/jNQXAC9IVRw' } },
    link: { type: 'link', url: 'https://example.com/a', preview: { url: 'https://example.com/a', title: 'A', fetchedAt: '2026-12-01T00:00:00.000Z' } },
    prompt: { type: 'prompt', caption: 'Mine', prompt: 'Do X', model: 'M', output: 'Y' },
    promptWithRepo: {
      type: 'prompt',
      prompt: 'Do X',
      repo: { owner: 'octocat', name: 'Hello-World', url: 'https://github.com/octocat/Hello-World' },
    },
  }

  it.each(Object.entries(inputs))('round-trips a %s post', (_, raw) => {
    const input = newPostInputSchema.parse(raw)
    const insert = postRow('author1', input, T0, 'post1')
    const row = { editedAt: null, caption: null, ...insert } as PostRow
    const post = toPost(row)
    const { id, authorId, createdAt, likeCount, commentCount, ...rest } = post
    expect({ id, authorId, createdAt, likeCount, commentCount }).toEqual({
      id: 'post1',
      authorId: 'author1',
      createdAt: T0.toISOString(),
      likeCount: 0,
      commentCount: 0,
    })
    expect(rest).toEqual(input)
  })

  it('stores the type-specific fields in body, and has_repo only for a repo', () => {
    const prompt = postRow('a', inputs.promptWithRepo, T0)
    expect(prompt.type).toBe('prompt')
    expect(prompt.hasRepo).toBe(true)
    expect(prompt.body).toMatchObject({ prompt: 'Do X', repo: { owner: 'octocat' } })
    expect(prompt.body).not.toHaveProperty('type')
    expect(prompt.body).not.toHaveProperty('caption')
    expect(postRow('a', inputs.prompt, T0).hasRepo).toBe(false)
    expect(postRow('a', inputs.text, T0).hasRepo).toBe(false)
    expect(postRow('a', inputs.text, T0).body).toEqual({})
  })

  it('creates a ULID id by default, zero counters, is not seed, and stores an empty caption as null', () => {
    const row = postRow('a', { type: 'text', caption: '' }, T0)
    expect(row.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(row).toMatchObject({ likeCount: 0, commentCount: 0, isSeed: false, caption: null, createdAt: T0 })
  })

  it('never stores the listing of a new post in body, and a code post keeps its fields byte for byte', () => {
    const code = '\tif (a) {  \r\n}\n'
    const input = newPostInputSchema.parse({
      type: 'code',
      code,
      language: 'TypeScript',
      listing: { title: 'T', category: 'code_snippets', tags: ['x'] },
    })
    const insert = postRow('a', input, T0, 'p')
    expect(insert.body).toEqual({ code, language: 'TypeScript' })
    expect(insert.body).not.toHaveProperty('listing')
    const prompt = postRow('a', newPostInputSchema.parse({ type: 'prompt', prompt: 'p', listing: { title: 'T', category: 'prompts' } }), T0)
    expect(prompt.body).toEqual({ prompt: 'p' })
    expect(toPost({ editedAt: null, caption: null, ...prompt } as PostRow)).not.toHaveProperty('listing')
  })

  it('maps editedAt when present', () => {
    const row = { ...postRow('a', inputs.text, T0, 'p'), editedAt: T1 } as PostRow
    expect(toPost(row).editedAt).toBe(T1.toISOString())
  })
})

describe('toComment, toFriendRequest and toNotification', () => {
  it('map timestamps to ISO strings and leave out nulls', () => {
    expect(toComment({ id: 'c', postId: 'p', authorId: 'a', body: 'x', createdAt: T0, editedAt: null, isSeed: false })).toEqual({
      id: 'c',
      postId: 'p',
      authorId: 'a',
      body: 'x',
      createdAt: T0.toISOString(),
    })
    expect(
      toFriendRequest({ id: 'r', fromId: 'a', toId: 'b', status: 'accepted', createdAt: T0, respondedAt: T1, isSeed: false }),
    ).toEqual({ id: 'r', fromId: 'a', toId: 'b', status: 'accepted', createdAt: T0.toISOString(), respondedAt: T1.toISOString() })
    expect(
      toNotification({
        id: 'n',
        recipientId: 'b',
        type: 'like',
        actorIds: ['c', 'a'],
        postId: 'p',
        requestId: null,
        commentId: null,
        conversationId: null,
        messageId: null,
        groupKey: 'like:p',
        createdAt: T0,
        updatedAt: T1,
        readAt: null,
        isSeed: false,
      }),
    ).toEqual({
      id: 'n',
      recipientId: 'b',
      type: 'like',
      actorIds: ['c', 'a'],
      postId: 'p',
      createdAt: T0.toISOString(),
      updatedAt: T1.toISOString(),
      groupKey: 'like:p',
    })
  })
})

describe('images (IM.8)', () => {
  const mediaRow = (over: Partial<MediaRow> = {}): MediaRow => ({
    id: 'm1',
    ownerId: 'u1',
    kind: 'post',
    mime: 'image/webp',
    width: 800,
    height: 600,
    bytes: 1234,
    sha256: null,
    status: 'ready',
    thumb: 'unknown',
    thumbCheckedAt: null,
    createdAt: T0,
    attachedAt: null,
    isSeed: false,
    ...over,
  })

  it('toUser adds avatarMediaId only when set', () => {
    expect(toUser(userRow(), profileRow())).not.toHaveProperty('avatarMediaId')
    expect(toUser(userRow(), profileRow({ avatarMediaId: 'm1' })).avatarMediaId).toBe('m1')
  })

  it('toNotification adds commentId only when set', () => {
    const row = { id: 'n', recipientId: 'b', type: 'mention', actorIds: ['a'], postId: 'p', requestId: null, conversationId: null, messageId: null, groupKey: null, createdAt: T0, updatedAt: T0, readAt: null, isSeed: false }
    expect(toNotification({ ...row, commentId: null })).not.toHaveProperty('commentId')
    expect(toNotification({ ...row, commentId: 'c1' })).toMatchObject({ type: 'mention', commentId: 'c1' })
  })

  it('toMedia leaves out the server-only fields and unset times', () => {
    expect(toMedia(mediaRow())).toEqual({
      id: 'm1',
      ownerId: 'u1',
      kind: 'post',
      mime: 'image/webp',
      width: 800,
      height: 600,
      bytes: 1234,
      status: 'ready',
      thumb: 'unknown',
      createdAt: T0.toISOString(),
    })
    expect(toMedia(mediaRow({ attachedAt: T1 })).attachedAt).toBe(T1.toISOString())
  })

  it('toPostImageView joins an image row with its media dimensions and leaves out an empty alt', () => {
    const image: PostImageRow = { postId: 'p', mediaId: 'm1', position: 0, alt: null }
    expect(toPostImageView(image, mediaRow())).toEqual({ mediaId: 'm1', width: 800, height: 600, mime: 'image/webp', thumbReady: false })
    expect(toPostImageView({ ...image, alt: 'A chart' }, mediaRow({ mime: 'image/gif' }))).toEqual({
      mediaId: 'm1',
      alt: 'A chart',
      width: 800,
      height: 600,
      mime: 'image/gif',
      thumbReady: false,
    })
  })

  it('toPostImageView says the thumbnail is ready only when the media row says so (unknown and none are not)', () => {
    const image: PostImageRow = { postId: 'p', mediaId: 'm1', position: 0, alt: null }
    expect(toPostImageView(image, mediaRow({ thumb: 'ready' })).thumbReady).toBe(true)
    expect(toPostImageView(image, mediaRow({ thumb: 'unknown' })).thumbReady).toBe(false)
    expect(toPostImageView(image, mediaRow({ thumb: 'none' })).thumbReady).toBe(false)
  })

  it('postRow keeps images out of body (they live in post_images), and toPost adds them back in order', () => {
    const input: NewPostInput = { type: 'prompt', prompt: 'P', images: [{ mediaId: 'm1' }] }
    const row = postRow('a', input, T0, 'p1')
    expect(row.body).toEqual({ prompt: 'P' })
    const views = [{ mediaId: 'm1', width: 8, height: 6, mime: 'image/webp' as const, thumbReady: false }]
    const post = toPost({ ...(row as PostRow), editedAt: null, caption: null }, views)
    expect(post).toMatchObject({ type: 'prompt', prompt: 'P', images: views })
  })

  it('toPost gives an image post an images list even when none were joined, and a text post none', () => {
    const row = { ...(postRow('a', { type: 'text', caption: 'c' }, T0, 'p1') as PostRow), editedAt: null }
    expect(toPost(row)).not.toHaveProperty('images')
    expect(toPost({ ...row, type: 'image', body: {} })).toMatchObject({ type: 'image', images: [] })
  })
})

describe('chat (RC.4)', () => {
  const conversationRow = (over: Partial<ConversationRow> = {}): ConversationRow => ({
    id: 'c1',
    kind: 'group',
    name: 'Project X',
    directKey: null,
    createdBy: 'u1',
    createdAt: T0,
    lastMessageAt: null,
    isSeed: false,
    ...over,
  })
  const memberRow = (over: Partial<ConversationMemberRow> = {}): ConversationMemberRow => ({
    id: 'cm1',
    conversationId: 'c1',
    userId: 'u1',
    role: 'owner',
    joinedAt: T0,
    leftAt: null,
    lastReadMessageId: null,
    muted: false,
    isSeed: false,
    ...over,
  })
  const messageRow = (over: Partial<MessageRow> = {}): MessageRow => ({
    id: 'x1',
    conversationId: 'c1',
    authorId: 'u1',
    clientId: 'k1',
    body: null,
    codeText: null,
    codeLabel: null,
    sharedPostId: null,
    system: null,
    createdAt: T0,
    editedAt: null,
    deletedAt: null,
    isSeed: false,
    ...over,
  })

  it('toNotification adds conversationId and messageId only when set', () => {
    const row = { id: 'n', recipientId: 'b', type: 'mention', actorIds: ['a'], postId: null, requestId: null, commentId: null, groupKey: null, createdAt: T0, updatedAt: T0, readAt: null, isSeed: false }
    const plain = toNotification({ ...row, conversationId: null, messageId: null })
    expect(plain).not.toHaveProperty('conversationId')
    expect(plain).not.toHaveProperty('messageId')
    expect(toNotification({ ...row, conversationId: 'c1', messageId: 'x1' })).toMatchObject({ conversationId: 'c1', messageId: 'x1' })
  })

  it('toConversation leaves out nulls and maps times to ISO strings', () => {
    expect(toConversation(conversationRow())).toEqual({ id: 'c1', kind: 'group', name: 'Project X', createdBy: 'u1', createdAt: T0.toISOString() })
    expect(toConversation(conversationRow({ kind: 'direct', name: null, directKey: 'a:b', createdBy: null, lastMessageAt: T1 }))).toEqual({
      id: 'c1',
      kind: 'direct',
      directKey: 'a:b',
      createdAt: T0.toISOString(),
      lastMessageAt: T1.toISOString(),
    })
  })

  it('toMember maps a period', () => {
    expect(toMember(memberRow())).toEqual({ id: 'cm1', conversationId: 'c1', userId: 'u1', role: 'owner', joinedAt: T0.toISOString(), muted: false })
    expect(toMember(memberRow({ role: 'member', leftAt: T1, lastReadMessageId: 'x9', muted: true }))).toEqual({
      id: 'cm1',
      conversationId: 'c1',
      userId: 'u1',
      role: 'member',
      joinedAt: T0.toISOString(),
      leftAt: T1.toISOString(),
      lastReadMessageId: 'x9',
      muted: true,
    })
  })

  it('toMessage nests the code block and leaves out what is not set', () => {
    expect(toMessage(messageRow({ body: 'hi' }))).toEqual({
      id: 'x1',
      conversationId: 'c1',
      authorId: 'u1',
      clientId: 'k1',
      body: 'hi',
      createdAt: T0.toISOString(),
    })
    expect(toMessage(messageRow({ codeText: 'x = 1', codeLabel: 'TypeScript', sharedPostId: 'p1', editedAt: T1, deletedAt: T1 }))).toMatchObject({
      code: { text: 'x = 1', label: 'TypeScript' },
      sharedPostId: 'p1',
      editedAt: T1.toISOString(),
      deletedAt: T1.toISOString(),
    })
    expect(toMessage(messageRow({ codeText: 'x = 1' })).code).toEqual({ text: 'x = 1' })
  })

  it('toMessage keeps a system line with no author, and takes the images it is given', () => {
    const system = { kind: 'added', actorId: 'u1', targetIds: ['u2'] } as const
    const line = toMessage(messageRow({ authorId: null, system }))
    expect(line).not.toHaveProperty('authorId')
    expect(line.system).toEqual(system)
    expect(line).not.toHaveProperty('images')
    const images = [{ mediaId: 'm1', width: 8, height: 6, mime: 'image/webp' as const }]
    expect(toMessage(messageRow(), images).images).toEqual(images)
  })
})

describe('market mappers (MK.4)', () => {
  const listingRow = (over: Partial<ListingRow> = {}): ListingRow => ({
    postId: 'p1',
    title: 'Retry helper',
    titleKey: 'retry helper',
    category: 'code_snippets',
    tags: ['ts', 'retry'],
    notes: null,
    isTemplate: false,
    searchText: 'retry helper',
    listedAt: T0,
    unlistedAt: null,
    updatedAt: T1,
    saveCount: 2,
    usedCount: 3,
    ratingCount: 4,
    ratingSum: 17,
    bayesScore: '3.9',
    isSeed: false,
    ...over,
  })

  it('toListing maps timestamps, keeps the counters and leaves out nulls, server keys and the score', () => {
    expect(toListing(listingRow())).toEqual({
      postId: 'p1',
      title: 'Retry helper',
      category: 'code_snippets',
      tags: ['ts', 'retry'],
      listedAt: T0.toISOString(),
      updatedAt: T1.toISOString(),
      saveCount: 2,
      usedCount: 3,
      ratingCount: 4,
      ratingSum: 17,
    })
    expect(toListing(listingRow({ notes: 'Use it.', isTemplate: true, unlistedAt: T1 }))).toMatchObject({
      notes: 'Use it.',
      isTemplate: true,
      unlistedAt: T1.toISOString(),
    })
  })

  it('toListingSummary says whether the listing is listed', () => {
    expect(toListingSummary(listingRow())).toEqual({ title: 'Retry helper', category: 'code_snippets', tags: ['ts', 'retry'], listed: true })
    expect(toListingSummary(listingRow({ unlistedAt: T1 })).listed).toBe(false)
  })

  it('toListingSave, toListingUse and toListingRating map the rows', () => {
    const save: ListingSaveRow = { postId: 'p1', userId: 'u1', createdAt: T0, isSeed: false }
    expect(toListingSave(save)).toEqual({ postId: 'p1', userId: 'u1', createdAt: T0.toISOString() })
    const use: ListingUseRow = { postId: 'p1', userId: 'u1', firstAt: T0, via: 'github', isSeed: false }
    expect(toListingUse(use)).toEqual({ postId: 'p1', userId: 'u1', firstAt: T0.toISOString(), via: 'github' })
    const rating: ListingRatingRow = { postId: 'p1', userId: 'u1', stars: 4, review: null, createdAt: T0, editedAt: null, isSeed: false }
    expect(toListingRating(rating)).toEqual({ postId: 'p1', userId: 'u1', stars: 4, createdAt: T0.toISOString() })
    expect(toListingRating({ ...rating, review: 'Solid', editedAt: T1 })).toMatchObject({ review: 'Solid', editedAt: T1.toISOString() })
  })
})
