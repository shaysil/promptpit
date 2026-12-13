/** Bump when the seed content changes in a way a deployed database should pick up (`app_meta.seed_version`). 3: ULID-shaped seed ids, image posts, avatars and mentions (IM.21): run `db:unseed` then `db:seed`. */
export const SEED_VERSION = 3
export const SEED_VERSION_KEY = 'seed_version'
