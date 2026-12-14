/** Bump when the seed content changes in a way a deployed database should pick up (`app_meta.seed_version`). 3: ULID-shaped seed ids, image posts, avatars and mentions (IM.21): run `db:unseed` then `db:seed`. 4: three direct chats and a group with unread messages, a code block, a shared post and a mention of the demo student (RC.21): ids of earlier content are unchanged, so `db:seed` alone adds them (no unseed); a direct chat between two seed people that a real chat already holds is skipped, and the run says so. */
export const SEED_VERSION = 4
export const SEED_VERSION_KEY = 'seed_version'
