// @mentions end to end (PLAN IM.22, IM-spec §4 to §6) on the phone (390 px) and desktop (1280 px) projects, in English and
// Hebrew: a new person picks Omar in the comment field, the comment shows his handle as a link, then Act as Omar (Settings,
// Demo tools) shows the mention alert, and opening it lands on that comment, marked for a moment. Needs no bucket.
// The person, the post and the comment are made for the test (the `people` fixture) and deleted with the post.
import { SEED_USERS } from '../../api/_db/seed/users.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { noSidewaysScroll } from './image-helpers.ts'

const omar = SEED_USERS.find((u) => u.handle === 'omar-haddad')!

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`mentions (${lang})`, () => {
    test.use({ lang })

    test('mention Omar in a comment; as Omar the alert opens that comment, marked', async ({ people }) => {
      const [me] = await people('mention', 1)
      const created = await me!.api.post('/api/data/posts', { data: { type: 'text', caption: `Mention target ${me!.handle}` } })
      expect(created.ok()).toBe(true)
      const postId: string = (await created.json()).data.id
      const page = me!.page
      try {
        // The person writes "@om", and the picker offers Omar; picking him puts his handle in the text.
        await page.goto(`/p/${postId}`)
        const field = page.getByRole('combobox', { name: t.comments.field })
        await field.click()
        await field.pressSequentially('hello @omar')
        const picker = page.getByRole('listbox', { name: t.mentions.picker })
        await expect(picker).toBeVisible()
        await picker.getByRole('option', { name: new RegExp(omar.name) }).click()
        await expect(picker).toHaveCount(0)
        await field.pressSequentially('what do you think?')
        await page.getByRole('button', { name: t.comments.send, exact: true }).click()

        // The comment shows Omar's current handle as a link to his profile, never the stored token.
        const comment = page.locator('[data-slot="comment"]', { hasText: 'what do you think?' })
        await expect(comment).toHaveCount(1)
        const link = comment.getByRole('link', { name: `@${omar.handle}` })
        await expect(link).toHaveAttribute('href', `/u/${omar.handle}`)
        // The handle is Latin text in a line that may be Hebrew: it is isolated and reads left to right.
        await expect(link.locator('bdi')).toHaveAttribute('dir', 'ltr')
        await expect(comment).not.toContainText('<@')
        expect(await noSidewaysScroll(page)).toBe(true)

        // Act as Omar: the local-only demo tool changes this browser context's session, not the server's accounts.
        await page.goto('/settings#demo')
        const demo = page.locator('section#demo')
        await demo.getByRole('combobox', { name: t.settings.demo.person }).selectOption({ label: omar.name })
        await demo.getByRole('button', { name: t.settings.demo.actAs, exact: true }).click()
        const whoAmI = async () => ((await (await page.request.get('/api/data/me')).json()) as { data: { user: { handle: string } } }).data.user.handle
        await expect.poll(whoAmI).toBe(omar.handle)

        await page.goto('/alerts')
        // The mention alert from this person (the new post has its own friend alert): its sentence says where you were mentioned ("... mentioned you in a comment").
        const alert = page.getByRole('main').locator(`a[href^="/p/${postId}#c-"]`).filter({ hasText: me!.name })
        await expect(alert).toHaveCount(1)
        for (const part of t.alerts.mention.comment.split('{{a}}')) await expect(alert).toContainText(part.trim())
        expect(await noSidewaysScroll(page)).toBe(true)
        await alert.click()

        // The post opens at the comment: its bubble is marked for two seconds (look first, the mark does not last), its
        // address names it and it has the focus; then the mark goes.
        const target = page.locator('[data-slot="comment"]', { hasText: 'what do you think?' })
        const bubble = target.locator('[data-slot="comment-bubble"]')
        await expect(bubble).toHaveAttribute('data-highlighted', 'true')
        await expect(page).toHaveURL(new RegExp(`/p/${postId}#c-`))
        await expect(target).toBeFocused()
        await expect(target.getByRole('link', { name: `@${omar.handle}` })).toBeVisible()
        await expect(bubble).not.toHaveAttribute('data-highlighted', 'true', { timeout: 5_000 })
        expect(await noSidewaysScroll(page)).toBe(true)
      } finally {
        await me!.api.delete(`/api/data/posts/${postId}`)
      }
    })
  })
}
