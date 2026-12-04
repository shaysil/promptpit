---
name: dependency-check
description: Use when adding, upgrading or removing any npm package (or a Python/pip package), after running npm install / npm ci / npm update / npx shadcn add, when package.json or package-lock.json changes, before a milestone gate or commit that touches dependencies, when `npm run deps:check` fails, or when asked whether the project's dependencies are genuine, safe, signed or from approved sources.
---

# Dependency check

Every package in this project must come from the official npm registry, unmodified, signed, free of known vulnerabilities, and each **direct** dependency must be the genuine project the docs meant, not a look-alike. The mechanical part is automated in `scripts/check-deps.mjs`; this skill covers running it and the judgment calls it can't make.

## 1. Run the check

```
npm run deps:check            # full check, needs network (~40 s)
npm run deps:check -- --offline   # lockfile-only checks, when there is no network
```

It is also part of `npm run verify`. Exit 0 means every check passed. Never report dependencies as safe from an `--offline` run: signatures, `npm audit` and the repo check were skipped.

## 2. Handle each failure

| FAIL line | Meaning | Fix |
|---|---|---|
| Registry is the official npm registry | `npm config` or an `.npmrc` points at another registry (or a scoped one) | Remove the override. Ask the owner if it was intentional. |
| Package install scripts are disabled | `.npmrc` lost `ignore-scripts=true`, or `npm_config_ignore_scripts` / another config overrides it | Restore the line. If a package truly needs its install script, ask the owner; never turn the setting off to make an install work. |
| package.json uses registry versions… | A `git:`/`github:`/`file:`/URL/`npm:` alias spec, or package.json and the lockfile disagree | Use a registry version. Run `npm install` to resync. A non-registry spec needs the owner's approval in `allowedNonRegistrySpecs`. |
| Every locked package comes from the registry… | A tarball from another host, or a missing/non-sha512 hash | Treat as possible tampering. Don't "fix" by editing the lockfile: delete the entry, reinstall from the registry, rerun, tell the owner. |
| Only approved packages run install scripts | A package runs pre/post-install code | Find who pulls it in (`npm explain <pkg>`). Prefer a version or alternative without it. Allowing it needs the owner's approval. |
| NEW direct dependency, not reviewed | A direct dependency isn't in `scripts/deps-policy.json` | Vet it (section 3), then add it to `reviewed`. |
| source repo is now X, reviewed as Y | The package's repository changed since review | Possible takeover or fork. Re-vet as if new; don't just copy the new URL. |
| Registry signatures verify | A tarball's registry signature is invalid or missing | Stop. Don't use the package. Tell the owner. |
| No known vulnerabilities… | `npm audit` found moderate+ issues | `npm audit` for details. Upgrade within the range, or to a fixed major if the task allows. If the vulnerable package is a transitive dev dependency whose parent pins an old range, a `package.json` `overrides` entry that moves it to a fixed version is acceptable (e.g. `@esbuild-kit/core-utils` -> esbuild `~0.25.12`, 2026-12-04); say so in the report. Never lower `auditLevel` to pass. |
| No unchecked package managers | A Python manifest appeared | Run `pip-audit` on it (ask the owner before installing it globally), pin hashes (`--require-hashes`), and confirm every package is from pypi.org. Extend this skill and script before relying on them. |

## 3. Vet a new direct dependency

Do this for every package the check reports as NEW, before adding it to the policy:

1. **It's needed.** The current task requires it, and nothing already installed does the job.
2. **It's the right name.** The exact name comes from the project's official docs (ask the `docs-researcher` if unsure), not from memory or a search result. Compare character by character: `react-dom` vs `reactdom`, scope `@tanstack/` vs `@tanstak/`.
3. **It's the genuine project.** `npm view <pkg>@<version> repository.url time.created maintainers dist.attestations --json`:
   - the repository is the project's official GitHub org (the one the docs link to)
   - the package isn't brand new (`time.created`) unless the docs say so
   - provenance (`dist.attestations`) is present when the project normally publishes it
4. **It's used.** Weekly downloads: `https://api.npmjs.org/downloads/point/last-week/<pkg>`. Very low numbers for a "popular" library are a red flag.
5. **It's quiet on install.** No install scripts (the check reports them).

Then add an entry to `reviewed` in `scripts/deps-policy.json`:
```json
"zod": { "repo": "github.com/colinhacks/zod", "reviewedAt": "2026-11-29", "reviewedVersion": "4.6.7" }
```
Copy `repo` from the script's NEW line (it is already normalized), rerun the check, and say in your report which package you added, why, and its repo.

## 4. Report

One line per check (PASS/FAIL), then any packages vetted or removed. Report "dependencies verified" only after a full (not `--offline`) run passed in this session.

## Red flags: stop and ask the owner

- You want to add something to `allowedInstallScripts` or `allowedNonRegistrySpecs`, or lower `auditLevel`.
- A lockfile `resolved` URL points anywhere but `https://registry.npmjs.org/`.
- A signature fails, or a reviewed package's repo changed.
- "It's a popular package, no need to vet it." Popular names are the ones typosquatted.
- "I'll just edit the policy so the check passes." The policy records a review; editing it without one defeats the check.
