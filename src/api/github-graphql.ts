import type {
  ApiError,
  ApiResult,
  BranchRef,
  CommitNode,
  RateLimitInfo,
  RepoGraphSnapshot,
  RepoId,
  TagRef,
} from '@/types/git';
import type {
  BranchPaginationUpdate,
  LoadMoreBranchesCatalogResponse,
  LoadMoreCommitsResponse,
} from '@/messaging/protocol';
import {
  buildAuthHeaders,
  classifyHttpError,
  extractSsoUrl,
  isSsoErrorText,
  parseRateLimit,
  splitCommitMessage,
} from './http';

const GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';
const BRANCH_BATCH_SIZE = 15;

interface GraphQLErrorItem {
  type?: string;
  message: string;
  path?: Array<string | number>;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLErrorItem[];
}

async function executeGraphQL<T>(
  pat: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<ApiResult<{ data: T; rateLimit?: RateLimitInfo }>> {
  let response: Response;
  try {
    response = await fetch(GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(pat),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message:
          err instanceof Error ? err.message : 'Network error contacting GitHub GraphQL API.',
      },
    };
  }

  const rateLimitFromHeaders = parseRateLimit(response.headers);

  if (!response.ok) {
    let text = '';
    try {
      const json = (await response.json()) as { message?: string };
      text = json.message ?? '';
    } catch {
      text = await response.text().catch(() => '');
    }
    return {
      ok: false,
      error: classifyHttpError(response.status, text, response.headers, true),
    };
  }

  let payload: GraphQLResponse<T>;
  try {
    payload = (await response.json()) as GraphQLResponse<T>;
  } catch {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN',
        message: 'Invalid JSON received from GitHub GraphQL API.',
        rateLimit: rateLimitFromHeaders,
      },
    };
  }

  if (payload.errors && payload.errors.length > 0) {
    const first = payload.errors[0]!;
    const combined = payload.errors.map((e) => e.message).join(' ');
    const ssoUrl = extractSsoUrl(response.headers, combined);

    if (ssoUrl || isSsoErrorText(combined) || first.type === 'FORBIDDEN') {
      if (ssoUrl || isSsoErrorText(combined)) {
        return {
          ok: false,
          error: {
            code: 'SSO_REQUIRED',
            message:
              'Your organization requires SAML SSO authorization for this Personal Access Token.',
            ssoUrl: ssoUrl ?? 'https://github.com/settings/tokens',
            rateLimit: rateLimitFromHeaders,
          },
        };
      }
    }

    if (first.type === 'RATE_LIMITED' || /rate limit/i.test(combined)) {
      return {
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: first.message,
          rateLimit: rateLimitFromHeaders,
        },
      };
    }

    // If data is completely missing or repository is null, return error
    if (!payload.data) {
      const error: ApiError = {
        code: first.type === 'NOT_FOUND' ? 'NOT_FOUND_OR_PRIVATE' : 'UNKNOWN',
        message: first.message,
        rateLimit: rateLimitFromHeaders,
      };
      return { ok: false, error };
    }
  }

  if (!payload.data) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN',
        message: 'GitHub GraphQL API returned empty data.',
        rateLimit: rateLimitFromHeaders,
      },
    };
  }

  return {
    ok: true,
    data: {
      data: payload.data,
      rateLimit: rateLimitFromHeaders,
    },
  };
}

interface RawCommitNode {
  oid: string;
  message: string;
  messageHeadline: string;
  messageBody: string;
  authoredDate: string;
  committedDate: string;
  url: string;
  author?: {
    name?: string | null;
    email?: string | null;
    avatarUrl?: string | null;
    user?: {
      login?: string | null;
      avatarUrl?: string | null;
    } | null;
  } | null;
  parents?: {
    nodes?: Array<{ oid: string } | null> | null;
  } | null;
}

interface RawHistoryConnection {
  pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };
  nodes?: Array<RawCommitNode | null> | null;
}

interface RawBranchRefNode {
  name: string;
  target?: {
    oid?: string;
    committedDate?: string;
  } | null;
}

interface RawTagRefNode {
  name: string;
  target?: {
    oid?: string;
    target?: {
      oid?: string;
    } | null;
  } | null;
}

interface RepoMetadataQueryData {
  rateLimit?: {
    limit: number;
    remaining: number;
    resetAt: string;
  } | null;
  repository: {
    isPrivate: boolean;
    defaultBranchRef?: {
      name: string;
      target?: {
        oid?: string;
        committedDate?: string;
      } | null;
    } | null;
    refs?: {
      pageInfo: {
        hasNextPage: boolean;
        endCursor: string | null;
      };
      nodes?: Array<RawBranchRefNode | null> | null;
    } | null;
    tags?: {
      nodes?: Array<RawTagRefNode | null> | null;
    } | null;
  } | null;
}

const REPO_METADATA_QUERY = `
  query RepoGraphMeta($owner: String!, $repo: String!) {
    rateLimit {
      limit
      remaining
      resetAt
    }
    repository(owner: $owner, name: $repo) {
      isPrivate
      defaultBranchRef {
        name
        target {
          ... on Commit {
            oid
            committedDate
          }
        }
      }
      refs(
        refPrefix: "refs/heads/"
        first: 100
        orderBy: { field: TAG_COMMIT_DATE, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          target {
            ... on Commit {
              oid
              committedDate
            }
          }
        }
      }
      tags: refs(
        refPrefix: "refs/tags/"
        first: 100
        orderBy: { field: TAG_COMMIT_DATE, direction: DESC }
      ) {
        nodes {
          name
          target {
            ... on Commit {
              oid
            }
            ... on Tag {
              target {
                ... on Commit {
                  oid
                }
              }
            }
          }
        }
      }
    }
  }
`;

const MORE_BRANCHES_QUERY = `
  query MoreBranches($owner: String!, $repo: String!, $cursor: String) {
    rateLimit {
      limit
      remaining
      resetAt
    }
    repository(owner: $owner, name: $repo) {
      refs(
        refPrefix: "refs/heads/"
        first: 100
        after: $cursor
        orderBy: { field: TAG_COMMIT_DATE, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          target {
            ... on Commit {
              oid
              committedDate
            }
          }
        }
      }
    }
  }
`;

function mapGraphQLRateLimit(
  qlRateLimit?: { limit: number; remaining: number; resetAt: string } | null,
  headerRateLimit?: RateLimitInfo,
): RateLimitInfo | undefined {
  if (qlRateLimit) {
    return {
      limit: qlRateLimit.limit,
      remaining: qlRateLimit.remaining,
      resetAt: new Date(qlRateLimit.resetAt).getTime(),
    };
  }
  return headerRateLimit;
}

function mapRawCommit(raw: RawCommitNode): CommitNode {
  const split = splitCommitMessage(raw.message ?? raw.messageHeadline ?? '');
  return {
    sha: raw.oid,
    shortSha: raw.oid.slice(0, 7),
    message: raw.message ?? raw.messageHeadline ?? '',
    subject: raw.messageHeadline || split.subject,
    body: raw.messageBody ?? split.body,
    parents: (raw.parents?.nodes ?? [])
      .filter((p): p is { oid: string } => Boolean(p?.oid))
      .map((p) => p.oid),
    authorName: raw.author?.name || raw.author?.user?.login || 'Unknown',
    authorEmail: raw.author?.email || '',
    authorLogin: raw.author?.user?.login || undefined,
    authorAvatarUrl:
      raw.author?.user?.avatarUrl || raw.author?.avatarUrl || undefined,
    authoredDate: raw.authoredDate || raw.committedDate,
    committedDate: raw.committedDate || raw.authoredDate,
    htmlUrl: raw.url,
  };
}

interface BranchHistoryBatchRequest {
  name: string;
  cursor: string | null;
}

async function fetchBranchHistoriesBatch(
  pat: string,
  repo: RepoId,
  batch: BranchHistoryBatchRequest[],
  commitsPerBranch: number,
): Promise<ApiResult<LoadMoreCommitsResponse>> {
  if (batch.length === 0) {
    return {
      ok: true,
      data: { commits: [], updatedBranches: [] },
    };
  }

  const varDefs = [
    '$owner: String!',
    '$repo: String!',
    '$first: Int!',
    ...batch.flatMap((_, idx) => [`$b${idx}: String!`, `$c${idx}: String`]),
  ];

  const fields = batch.map(
    (_, idx) => `
      b${idx}: ref(qualifiedName: $b${idx}) {
        target {
          ... on Commit {
            history(first: $first, after: $c${idx}) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                oid
                message
                messageHeadline
                messageBody
                authoredDate
                committedDate
                url
                author {
                  name
                  email
                  avatarUrl
                  user {
                    login
                    avatarUrl
                  }
                }
                parents(first: 10) {
                  nodes {
                    oid
                  }
                }
              }
            }
          }
        }
      }
    `,
  );

  const query = `
    query BranchHistories(${varDefs.join(', ')}) {
      rateLimit {
        limit
        remaining
        resetAt
      }
      repository(owner: $owner, name: $repo) {
        ${fields.join('\n')}
      }
    }
  `;

  const variables: Record<string, unknown> = {
    owner: repo.owner,
    repo: repo.repo,
    first: commitsPerBranch,
  };
  batch.forEach((item, idx) => {
    variables[`b${idx}`] = `refs/heads/${item.name}`;
    variables[`c${idx}`] = item.cursor;
  });

  type BatchData = {
    rateLimit?: { limit: number; remaining: number; resetAt: string } | null;
    repository: Record<
      string,
      { target?: { history?: RawHistoryConnection | null } | null } | null
    > | null;
  };

  const result = await executeGraphQL<BatchData>(pat, query, variables);
  if (!result.ok) return result;

  const repoData = result.data.data.repository;
  if (!repoData) {
    return {
      ok: false,
      error: {
        code: 'NOT_FOUND_OR_PRIVATE',
        message: 'Repository could not be found or accessed.',
        rateLimit: result.data.rateLimit,
      },
    };
  }

  const commitsBySha = new Map<string, CommitNode>();
  const updatedBranches: BranchPaginationUpdate[] = [];

  batch.forEach((item, idx) => {
    const refData = repoData[`b${idx}`];
    const history = refData?.target?.history;
    if (!history) {
      updatedBranches.push({
        name: item.name,
        cursor: null,
        hasMore: false,
      });
      return;
    }

    for (const node of history.nodes ?? []) {
      if (node?.oid && !commitsBySha.has(node.oid)) {
        commitsBySha.set(node.oid, mapRawCommit(node));
      }
    }

    updatedBranches.push({
      name: item.name,
      cursor: history.pageInfo.endCursor,
      hasMore: history.pageInfo.hasNextPage,
    });
  });

  return {
    ok: true,
    data: {
      commits: Array.from(commitsBySha.values()),
      updatedBranches,
      rateLimit: mapGraphQLRateLimit(
        result.data.data.rateLimit,
        result.data.rateLimit,
      ),
    },
  };
}

export async function fetchBranchHistoriesGraphQL(
  pat: string,
  repo: RepoId,
  branches: BranchHistoryBatchRequest[],
  commitsPerBranch: number,
): Promise<ApiResult<LoadMoreCommitsResponse>> {
  const allCommits = new Map<string, CommitNode>();
  const allUpdated: BranchPaginationUpdate[] = [];
  let latestRateLimit: RateLimitInfo | undefined;

  for (let i = 0; i < branches.length; i += BRANCH_BATCH_SIZE) {
    const slice = branches.slice(i, i + BRANCH_BATCH_SIZE);
    const batchResult = await fetchBranchHistoriesBatch(
      pat,
      repo,
      slice,
      commitsPerBranch,
    );
    if (!batchResult.ok) {
      return batchResult;
    }
    latestRateLimit = batchResult.data.rateLimit ?? latestRateLimit;
    for (const c of batchResult.data.commits) {
      allCommits.set(c.sha, c);
    }
    allUpdated.push(...batchResult.data.updatedBranches);
  }

  return {
    ok: true,
    data: {
      commits: Array.from(allCommits.values()),
      updatedBranches: allUpdated,
      rateLimit: latestRateLimit,
    },
  };
}

export async function loadInitialGraphGraphQL(
  pat: string,
  repo: RepoId,
  branchLimit: number,
  commitsPerBranch: number,
): Promise<ApiResult<RepoGraphSnapshot>> {
  const metaResult = await executeGraphQL<RepoMetadataQueryData>(
    pat,
    REPO_METADATA_QUERY,
    { owner: repo.owner, repo: repo.repo },
  );
  if (!metaResult.ok) return metaResult;

  const repoData = metaResult.data.data.repository;
  if (!repoData) {
    return {
      ok: false,
      error: {
        code: 'NOT_FOUND_OR_PRIVATE',
        message:
          'Repository not found or not accessible with the provided Personal Access Token.',
        rateLimit: mapGraphQLRateLimit(
          metaResult.data.data.rateLimit,
          metaResult.data.rateLimit,
        ),
      },
    };
  }

  const defaultBranch = repoData.defaultBranchRef?.name ?? 'main';
  const branchMap = new Map<string, BranchRef>();

  if (repoData.defaultBranchRef?.name && repoData.defaultBranchRef.target?.oid) {
    branchMap.set(repoData.defaultBranchRef.name, {
      name: repoData.defaultBranchRef.name,
      sha: repoData.defaultBranchRef.target.oid,
      isDefault: true,
      committedDate: repoData.defaultBranchRef.target.committedDate,
      isLoaded: false,
      hasMore: false,
      cursor: null,
    });
  }

  for (const node of repoData.refs?.nodes ?? []) {
    if (!node?.name || !node.target?.oid) continue;
    if (!branchMap.has(node.name)) {
      branchMap.set(node.name, {
        name: node.name,
        sha: node.target.oid,
        isDefault: node.name === defaultBranch,
        committedDate: node.target.committedDate,
        isLoaded: false,
        hasMore: false,
        cursor: null,
      });
    }
  }

  // Sort: default branch first, then most recently committed branches first
  const sortedBranches = Array.from(branchMap.values()).sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const ta = a.committedDate ? Date.parse(a.committedDate) : 0;
    const tb = b.committedDate ? Date.parse(b.committedDate) : 0;
    return tb - ta;
  });

  const tags: TagRef[] = [];
  for (const t of repoData.tags?.nodes ?? []) {
    if (!t?.name) continue;
    const sha = t.target?.oid || t.target?.target?.oid;
    if (sha) {
      tags.push({ name: t.name, sha });
    }
  }

  const branchesToLoad = sortedBranches.slice(0, branchLimit);
  const historyResult = await fetchBranchHistoriesGraphQL(
    pat,
    repo,
    branchesToLoad.map((b) => ({ name: b.name, cursor: null })),
    commitsPerBranch,
  );
  if (!historyResult.ok) return historyResult;

  const updateMap = new Map(
    historyResult.data.updatedBranches.map((u) => [u.name, u]),
  );

  const finalBranches = sortedBranches.map((b) => {
    const update = updateMap.get(b.name);
    if (!update) return b;
    return {
      ...b,
      isLoaded: true,
      cursor: update.cursor,
      hasMore: update.hasMore,
    };
  });

  const commits: Record<string, CommitNode> = {};
  for (const c of historyResult.data.commits) {
    commits[c.sha] = c;
  }

  const rateLimit =
    historyResult.data.rateLimit ??
    mapGraphQLRateLimit(metaResult.data.data.rateLimit, metaResult.data.rateLimit);

  return {
    ok: true,
    data: {
      repo,
      defaultBranch,
      isPrivate: repoData.isPrivate,
      authMode: 'graphql-pat',
      branches: finalBranches,
      tags,
      commits,
      hasMoreBranches: repoData.refs?.pageInfo.hasNextPage ?? false,
      branchesCursor: repoData.refs?.pageInfo.endCursor ?? null,
      rateLimit,
      loadedBranchCount: branchesToLoad.length,
    },
  };
}

export async function loadMoreBranchesCatalogGraphQL(
  pat: string,
  repo: RepoId,
  cursor: string | null,
  defaultBranch: string,
): Promise<ApiResult<LoadMoreBranchesCatalogResponse>> {
  interface MoreBranchesData {
    rateLimit?: { limit: number; remaining: number; resetAt: string } | null;
    repository: {
      refs?: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes?: Array<RawBranchRefNode | null> | null;
      } | null;
    } | null;
  }

  const res = await executeGraphQL<MoreBranchesData>(pat, MORE_BRANCHES_QUERY, {
    owner: repo.owner,
    repo: repo.repo,
    cursor,
  });
  if (!res.ok) return res;

  const refs = res.data.data.repository?.refs;
  const branches: BranchRef[] = [];
  for (const node of refs?.nodes ?? []) {
    if (!node?.name || !node.target?.oid) continue;
    branches.push({
      name: node.name,
      sha: node.target.oid,
      isDefault: node.name === defaultBranch,
      committedDate: node.target.committedDate,
      isLoaded: false,
      hasMore: false,
      cursor: null,
    });
  }

  return {
    ok: true,
    data: {
      branches,
      hasMoreBranches: refs?.pageInfo.hasNextPage ?? false,
      branchesCursor: refs?.pageInfo.endCursor ?? null,
      rateLimit: mapGraphQLRateLimit(res.data.data.rateLimit, res.data.rateLimit),
    },
  };
}
