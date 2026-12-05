import type { RepoId } from '@/types/git';

const RESERVED_TOP_LEVEL_PATHS = new Set([
  'about',
  'account',
  'advisories',
  'apps',
  'blog',
  'business',
  'careers',
  'codespaces',
  'collections',
  'contact',
  'copilot',
  'customer-stories',
  'dashboard',
  'discussions',
  'edu',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'gists',
  'global',
  'integrations',
  'issues',
  'join',
  'login',
  'logout',
  'marketplace',
  'mobile',
  'new',
  'nonprofit',
  'notifications',
  'open-source',
  'organizations',
  'orgs',
  'password_reset',
  'pricing',
  'pulls',
  'readme',
  'releases',
  'search',
  'security',
  'sessions',
  'settings',
  'showcases',
  'signup',
  'site',
  'solutions',
  'sponsors',
  'stars',
  'status',
  'team',
  'teams',
  'topics',
  'trending',
  'users',
  'watching',
]);

export const GRAPH_TAB_PARAM = 'tab';
export const GRAPH_TAB_VALUE = 'branch-graph';

export function parseGitHubRepoUrl(urlLike: string | URL): RepoId | null {
  try {
    const url = typeof urlLike === 'string' ? new URL(urlLike) : urlLike;
    if (url.hostname !== 'github.com') return null;

    const segments = url.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length < 2) return null;

    const [owner, repo] = segments;
    if (!owner || !repo) return null;
    if (RESERVED_TOP_LEVEL_PATHS.has(owner.toLowerCase())) return null;
    if (owner.startsWith('.') || repo.startsWith('.')) return null;

    return {
      owner: decodeURIComponent(owner),
      repo: decodeURIComponent(repo.replace(/\.git$/, '')),
    };
  } catch {
    return null;
  }
}

export function isGraphTabUrl(urlLike: string | URL): boolean {
  try {
    const url = typeof urlLike === 'string' ? new URL(urlLike) : urlLike;
    return url.searchParams.get(GRAPH_TAB_PARAM) === GRAPH_TAB_VALUE;
  } catch {
    return false;
  }
}

export function buildGraphTabUrl(repo: RepoId): string {
  return `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}?${GRAPH_TAB_PARAM}=${GRAPH_TAB_VALUE}`;
}
