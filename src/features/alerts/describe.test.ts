import { beforeAll, describe, expect, it } from 'vitest'
import type { Reaction } from '@shared/rules/reactions.ts'
import i18n, { initI18n } from '@/i18n'
import he from '@/i18n/he.json'
import type { Notification } from '@/data/types'
import { isolate } from '@/lib/bidi'
import { describeNotification } from './describe'

beforeAll(async () => {
  await initI18n('en')
  await i18n.loadLanguages('he') // Hebrew is loaded on demand (src/i18n/index.ts); these tests read it by name.
})

const alert = (type: Notification['type'], actorIds: string[]): Notification & { reaction?: Reaction | 'mixed' } => ({
  id: 'n1',
  recipientId: 'me',
  type,
  actorIds,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})
const people = (...names: string[]) => names.map((displayName) => ({ displayName }))
const [omar, maya] = [isolate('Omar'), isolate('Maya')]

const text = (n: Notification & { reaction?: Reaction | 'mixed' }, names: string[], requestStatus?: 'pending' | 'accepted', lng = 'en', conversationName?: string) => {
  const { key, values } = describeNotification(n, people(...names), { requestStatus, ...(conversationName ? { conversationName } : {}) })
  return i18n.t(key as never, { ...values, lng }) as unknown as string
}

describe('describeNotification (SPEC §6.10)', () => {
  it.each([
    ['like', 'liked your post'],
    ['comment', 'commented on your post'],
  ] as const)('names one, two, then the first and the others for %s alerts', (type, did) => {
    expect(text(alert(type, ['a']), ['Omar'])).toBe(`${omar} ${did}`)
    expect(text(alert(type, ['a', 'b']), ['Omar', 'Maya'])).toBe(`${omar} and ${maya} ${did}`)
    expect(text(alert(type, ['a', 'b', 'c']), ['Omar', 'Maya', 'Ben'])).toBe(`${omar} and 2 others ${did}`)
  })

  it('counts the others from the alert, so three people are "2 others" and Hebrew takes its form for two', () => {
    const three = alert('like', ['a', 'b', 'c'])
    expect(describeNotification(three, people('Omar', 'Maya', 'Ben'), {}).values.count).toBe(2)
    expect(text(three, ['Omar', 'Maya', 'Ben'], undefined, 'he')).toBe(he.alerts.like.many_two.replace('{{a}}', omar))
    const five = alert('comment', ['a', 'b', 'c', 'd', 'e'])
    expect(text(five, ['Omar'], undefined, 'he')).toBe(
      he.alerts.comment.many_other.replace('{{a}}', omar).replace('{{count}}', '4'),
    )
  })

  describe('reactions (UX-spec §8.7)', () => {
    const like = (reaction?: Reaction | 'mixed', ids = ['a']) => ({ ...alert('like', ids), ...(reaction ? { reaction } : {}) })
    const fire = isolate('\u{1F525}')

    it('names the glyph for one, two and many actors who all used the same reaction', () => {
      expect(text(like('fire'), ['Omar'])).toBe(`${omar} reacted ${fire} to your post`)
      expect(text(like('fire', ['a', 'b']), ['Omar', 'Maya'])).toBe(`${omar} and ${maya} reacted ${fire} to your post`)
      expect(text(like('fire', ['a', 'b', 'c']), ['Omar', 'Maya', 'Ben'])).toBe(`${omar} and 2 others reacted ${fire} to your post`)
      expect(text(like('fire', ['a', 'b', 'c', 'd']), ['Omar'])).toBe(`${omar} and 3 others reacted ${fire} to your post`)
    })

    it('says only "reacted" when the reactions differ', () => {
      expect(text(like('mixed'), ['Omar'])).toBe(`${omar} reacted to your post`)
      expect(text(like('mixed', ['a', 'b']), ['Omar', 'Maya'])).toBe(`${omar} and ${maya} reacted to your post`)
      expect(text(like('mixed', ['a', 'b', 'c']), ['Omar', 'Maya', 'Ben'])).toBe(`${omar} and 2 others reacted to your post`)
    })

    it('keeps the old "liked" for all-like groups, with no data, and for other alert types', () => {
      expect(text(like(), ['Omar'])).toBe(`${omar} liked your post`)
      expect(text(like('like'), ['Omar'])).toBe(`${omar} liked your post`)
      expect(describeNotification(like('like'), people('Omar'), {}).key).toBe('alerts.like.single')
      expect(describeNotification({ ...alert('comment', ['a']), reaction: 'fire' } as Notification, people('Omar'), {}).key).toBe('alerts.comment.single')
    })

    it('has the Hebrew sentences, with the glyph isolated and the plural for two others', () => {
      expect(text(like('fire'), ['Omar'], undefined, 'he')).toBe(he.alerts.reaction.single.replace('{{a}}', omar).replace('{{glyph}}', fire))
      expect(text(like('fire', ['a', 'b', 'c']), ['Omar', 'Maya', 'Ben'], undefined, 'he')).toBe(
        he.alerts.reaction.many_two.replace('{{a}}', omar).replace('{{glyph}}', fire),
      )
      expect(text(like('mixed', ['a', 'b', 'c']), ['Omar', 'Maya', 'Ben'], undefined, 'he')).toBe(he.alerts.reactionMixed.many_two.replace('{{a}}', omar))
      expect(he.alerts.reaction.single).toContain('{{glyph}}')
    })
  })

  it('a friend request reads as sent while it waits and as friends once accepted', () => {
    const request = alert('friend_request', ['a'])
    expect(text(request, ['Omar'], 'pending')).toBe(`${omar} sent you a friend request`)
    expect(text(request, ['Omar'])).toBe(`${omar} sent you a friend request`)
    expect(text(request, ['Omar'], 'accepted')).toBe(`You and ${omar} are now friends`)
  })

  it('says where a mention was, in a post or in a comment, in English and Hebrew', () => {
    const post = alert('mention', ['a'])
    const inComment = { ...post, commentId: 'c1' }
    expect(text(post, ['Omar'])).toBe(`${omar} mentioned you in a post`)
    expect(text(inComment, ['Omar'])).toBe(`${omar} mentioned you in a comment`)
    expect(text(post, ['Omar'], undefined, 'he')).toBe(he.alerts.mention.post.replace('{{a}}', omar))
    expect(text(inComment, ['Omar'], undefined, 'he')).toBe(he.alerts.mention.comment.replace('{{a}}', omar))
    expect(text(inComment, ['Omar'], undefined, 'he')).not.toBe(text(post, ['Omar'], undefined, 'he'))
  })

  it('says where a chat mention was: in the named group, or in a message of a direct conversation, in English and Hebrew', () => {
    const inChat = { ...alert('mention', ['a']), conversationId: 'k1', messageId: 'm1' }
    const name = isolate('Project X')
    expect(text(inChat, ['Omar'], undefined, 'en', 'Project X')).toBe(`${omar} mentioned you in ${name}`)
    expect(text(inChat, ['Omar'], undefined, 'en')).toBe(`${omar} mentioned you in a message`)
    expect(text(inChat, ['Omar'], undefined, 'he', 'Project X')).toBe(he.alerts.mention.group.replace('{{a}}', omar).replace('{{name}}', name))
    expect(text(inChat, ['Omar'], undefined, 'he')).toBe(he.alerts.mention.direct.replace('{{a}}', omar))
    // A chat mention that also names a post (it never does today) is still a chat mention.
    expect(describeNotification({ ...inChat, postId: 'p1' }, people('Omar'), {}).key).toBe('alerts.mention.direct')
  })

  it('isolates a group name so a Hebrew name inside English keeps its direction', () => {
    const inChat = { ...alert('mention', ['a']), conversationId: 'k1', messageId: 'm1' }
    expect(describeNotification(inChat, people('Omar'), { conversationName: 'קבוצת פרויקט' }).values).toEqual({ a: omar, name: isolate('קבוצת פרויקט') })
  })

  it('never groups a mention: it names one person whatever the actor list holds', () => {
    expect(describeNotification(alert('mention', ['a', 'b', 'c']), people('Omar', 'Maya', 'Ben'), {}).values).toEqual({ a: omar })
  })

  it('has the accept and new-post sentences', () => {
    expect(text(alert('friend_accept', ['a']), ['Omar'], 'accepted')).toBe(`${omar} accepted your friend request`)
    expect(text(alert('friend_post', ['a']), ['Omar'])).toBe(`${omar} shared a new post`)
  })
})
