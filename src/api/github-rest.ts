import type {
  ApiResult,
  BranchRef,
  CommitDetail,
  CommitFile,
  CommitFileStatus,
  CommitNode,
  PatVerificationResult,
  RateLimitInfo,
  RepoGraphSnapshot,
  RepoId,
  TagRef,
} from '@/types/git';
import type {
  BranchPaginationUpdate,
  LoadCommitDetailResponse,
  LoadMoreBranchesCatalogResponse,
  LoadMoreCommitsResponse,
} from '@/messaging/protocol';
import {
  buildAuthHeaders,
  classifyHttpError,
  parseRateLimit,
  splitCommitMessage,
} from './http';

const REST_BASE = 'https://api.github.com';
const PUBLIC_INITIAL_BRANCH_CAP = 8;

async function fetchRestJson<T>(
  path: string,
  pat?: string,
): Promise<ApiResult<{ data: T; headers: Headers; rateLimit?: RateLimitInfo }>> {
  let response: Response;
  try {
    response = await fetch(`${REST_BASE}${path}`, {
      method: 'GET',
      headers: buildAuthHeaders(pat),
    });
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message:
          err instanceof Error ? err.message : 'Network error contacting GitHub REST API.',
      },
    };
  }

  const rateLimit = parseRateLimit(response.headers);

  if (!response.ok) {
    let message = '';
    try {
      const errBody = (await response.json()) as { message?: string };
      message = errBody.message ?? '';
    } catch {
      message = await response.text().catch(() => '');
    }
    return {
      ok: false,
      error: classifyHttpError(
        response.status,
        message,
        response.headers,
        Boolean(pat && pat.trim().length > 0),
      ),
    };
  }

  try {
    const data = (await response.json()) as T;
    return { ok: true, data: { data, headers: response.headers, rateLimit } };
  } catch {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN',
        message: 'Failed to parse JSON from GitHub REST API.',
        rateLimit,
      },
    };
  }
}

interface RestRepo {
  private: boolean;
  default_branch: string;
}

interface RestBranch {
  name: string;
  commit: { sha: string };
}

interface RestTag {
  name: string;
  commit: { sha: string };
}

interface RestCommitListItem {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author?: { name?: string; email?: string; date?: string } | null;
    committer?: { name?: string; email?: string; date?: string } | null;
  };
  author?: { login?: string; avatar_url?: string } | null;
  parents?: Array<{ sha: string }>;
}

interface RestCommitDetail extends RestCommitListItem {
  stats?: { additions?: number; deletions?: number; total?: number };
  files?: Array<{
    filename: string;
    previous_filename?: string;
    status: string;
    additions: number;
    deletions: number;
    changes: number;
    blob_url?: string;
  }>;
}

function mapRestCommit(item: RestCommitListItem): CommitNode {
  const split = splitCommitMessage(item.commit.message ?? '');
  const authoredDate =
    item.commit.author?.date || item.commit.committer?.date || new Date(0).toISOString();
  const committedDate =
    item.commit.committer?.date || item.commit.author?.date || authoredDate;
  return {
    sha: item.sha,
    shortSha: item.sha.slice(0, 7),
    message: item.commit.message ?? '',
    subject: split.subject,
    body: split.body,
    parents: (item.parents ?? []).map((p) => p.sha),
    authorName: item.commit.author?.name || item.author?.login || 'Unknown',
    authorEmail: item.commit.author?.email || '',
    authorLogin: item.author?.login,
    authorAvatarUrl: item.author?.avatar_url,
    authoredDate,
    committedDate,
    htmlUrl: item.html_url,
  };
}

function hasNextLink(headers: Headers): boolean {
  const link = headers.get('link');
  return Boolean(link && /rel="next"/i.test(link));
}

export async function loadInitialGraphRestPublic(
  repo: RepoId,
  branchLimit: number,
  commitsPerBranch: number,
): Promise<ApiResult<RepoGraphSnapshot>> {
  const repoEnc = `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;

  const [repoRes, branchesRes, tagsRes] = await Promise.all([
    fetchRestJson<RestRepo>(`/repos/${repoEnc}`),
    fetchRestJson<RestBranch[]>(`/repos/${repoEnc}/branches?per_page=100&page=1`),
    fetchRestJson<RestTag[]>(`/repos/${repoEnc}/tags?per_page=100&page=1`),
  ]);

  if (!repoRes.ok) return repoRes;
  if (!branchesRes.ok) return branchesRes;

  const defaultBranch = repoRes.data.data.default_branch || 'main';
  const tags: TagRef[] = tagsRes.ok
    ? tagsRes.data.data.map((t) => ({ name: t.name, sha: t.commit.sha }))
    : [];

  const allBranches: BranchRef[] = branchesRes.data.data.map((b) => ({
    name: b.name,
    sha: b.commit.sha,
    isDefault: b.name === defaultBranch,
    isLoaded: false,
    hasMore: false,
    cursor: null,
    nextPage: 1,
  }));

  // Default branch first
  allBranches.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  // Cap initial branch fetches in unauthenticated mode to protect the 60 req/h limit
  const effectiveCap = Math.min(branchLimit, PUBLIC_INITIAL_BRANCH_CAP);
  const branchesToFetch = allBranches.slice(0, effectiveCap);

  const commits: Record<string, CommitNode> = {};
  let latestRateLimit = branchesRes.data.rateLimit ?? repoRes.data.rateLimit;
  const loadedNames = new Set<string>();
  const paginationByName = new Map<string, BranchPaginationUpdate>();

  const perPage = Math.min(Math.max(commitsPerBranch, 10), 50);

  for (const branch of branchesToFetch) {
    const res = await fetchRestJson<RestCommitListItem[]>(
      `/repos/${repoEnc}/commits?sha=${encodeURIComponent(branch.name)}&per_page=${perPage}&page=1`,
    );
    if (!res.ok) {
      if (res.error.code === 'RATE_LIMITED' && Object.keys(commits).length > 0) {
        latestRateLimit = res.error.rateLimit ?? latestRateLimit;
        break;
      }
      return res;
    }
    latestRateLimit = res.data.rateLimit ?? latestRateLimit;
    loadedNames.add(branch.name);

    const mapped = res.data.data.map(mapRestCommit);
    for (const c of mapped) {
      commits[c.sha] = c;
    }
    const more = hasNextLink(res.data.headers) && mapped.length === perPage;
    paginationByName.set(branch.name, {
      name: branch.name,
      cursor: null,
      hasMore: more,
      nextPage: more ? 2 : undefined,
    });
  }

  const finalBranches = allBranches.map((b) => {
    const pageInfo = paginationByName.get(b.name);
    if (!pageInfo) return b;
    const tipCommit = commits[b.sha];
    return {
      ...b,
      committedDate: tipCommit?.committedDate,
      isLoaded: loadedNames.has(b.name),
      hasMore: pageInfo.hasMore,
      nextPage: pageInfo.nextPage,
    };
  });

  const note =
    allBranches.length > effectiveCap
      ? `Public mode loads ${effectiveCap} of ${allBranches.length} branches initially to preserve the 60 req/h unauthenticated limit. Add a PAT in Settings for fast GraphQL loading of up to ${branchLimit}+ branches.`
      : undefined;

  return {
    ok: true,
    data: {
      repo,
      defaultBranch,
      isPrivate: repoRes.data.data.private,
      authMode: 'rest-public',
      branches: finalBranches,
      tags,
      commits,
      hasMoreBranches: hasNextLink(branchesRes.data.headers),
      branchesCursor: null,
      nextBranchesPage: hasNextLink(branchesRes.data.headers) ? 2 : undefined,
      rateLimit: latestRateLimit,
      loadedBranchCount: loadedNames.size,
      totalBranchLimitNote: note,
    },
  };
}

export async function fetchBranchCommitsRestPublic(
  repo: RepoId,
  branches: Array<{ name: string; nextPage?: number }>,
  commitsPerBranch: number,
): Promise<ApiResult<LoadMoreCommitsResponse>> {
  const repoEnc = `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;
  const perPage = Math.min(Math.max(commitsPerBranch, 10), 50);

  const commitsBySha = new Map<string, CommitNode>();
  const updatedBranches: BranchPaginationUpdate[] = [];
  let latestRateLimit: RateLimitInfo | undefined;

  for (const branch of branches) {
    const page = branch.nextPage ?? 1;
    const res = await fetchRestJson<RestCommitListItem[]>(
      `/repos/${repoEnc}/commits?sha=${encodeURIComponent(branch.name)}&per_page=${perPage}&page=${page}`,
    );
    if (!res.ok) return res;
    latestRateLimit = res.data.rateLimit ?? latestRateLimit;

    const mapped = res.data.data.map(mapRestCommit);
    for (const c of mapped) {
      commitsBySha.set(c.sha, c);
    }
    const more = hasNextLink(res.data.headers) && mapped.length === perPage;
    updatedBranches.push({
      name: branch.name,
      cursor: null,
      hasMore: more,
      nextPage: more ? page + 1 : undefined,
    });
  }

  return {
    ok: true,
    data: {
      commits: Array.from(commitsBySha.values()),
      updatedBranches,
      rateLimit: latestRateLimit,
    },
  };
}

export async function loadMoreBranchesCatalogRestPublic(
  repo: RepoId,
  nextPage: number,
  defaultBranch: string,
): Promise<ApiResult<LoadMoreBranchesCatalogResponse>> {
  const repoEnc = `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;
  const res = await fetchRestJson<RestBranch[]>(
    `/repos/${repoEnc}/branches?per_page=100&page=${nextPage}`,
  );
  if (!res.ok) return res;

  const more = hasNextLink(res.data.headers);
  return {
    ok: true,
    data: {
      branches: res.data.data.map((b) => ({
        name: b.name,
        sha: b.commit.sha,
        isDefault: b.name === defaultBranch,
        isLoaded: false,
        hasMore: false,
        cursor: null,
        nextPage: 1,
      })),
      hasMoreBranches: more,
      branchesCursor: null,
      nextBranchesPage: more ? nextPage + 1 : undefined,
      rateLimit: res.data.rateLimit,
    },
  };
}

export async function loadCommitDetailRest(
  repo: RepoId,
  sha: string,
  pat?: string,
): Promise<ApiResult<LoadCommitDetailResponse>> {
  const repoEnc = `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;
  const res = await fetchRestJson<RestCommitDetail>(
    `/repos/${repoEnc}/commits/${encodeURIComponent(sha)}`,
    pat,
  );
  if (!res.ok) return res;

  const base = mapRestCommit(res.data.data);
  const files: CommitFile[] = (res.data.data.files ?? []).map((f) => ({
    filename: f.filename,
    previousFilename: f.previous_filename,
    status: (f.status as CommitFileStatus) || 'modified',
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
    changes: f.changes ?? 0,
    blobUrl: f.blob_url,
  }));

  const detail: CommitDetail = {
    ...base,
    stats: {
      additions: res.data.data.stats?.additions ?? 0,
      deletions: res.data.data.stats?.deletions ?? 0,
      total: res.data.data.stats?.total ?? 0,
    },
    files,
  };

  return {
    ok: true,
    data: {
      detail,
      rateLimit: res.data.rateLimit,
    },
  };
}

export async function verifyPatRest(
  pat: string,
): Promise<ApiResult<PatVerificationResult>> {
  if (!pat.trim()) {
    return {
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Please enter a Personal Access Token first.',
      },
    };
  }

  interface RestUser {
    login: string;
    name: string | null;
    avatar_url: string;
  }

  const res = await fetchRestJson<RestUser>('/user', pat);
  if (!res.ok) return res;

  const scopesHeader = res.data.headers.get('x-oauth-scopes') ?? '';
  const scopes = scopesHeader
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    ok: true,
    data: {
      login: res.data.data.login,
      name: res.data.data.name,
      avatarUrl: res.data.data.avatar_url,
      scopes,
      rateLimit: res.data.rateLimit,
    },
  };
}
