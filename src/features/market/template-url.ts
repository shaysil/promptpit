/** `https://github.com/<owner>/<repo>/generate`: GitHub's "Use this template" page. */
export const templateUrl = (repo: { owner: string; name: string }) =>
  `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/generate`
