export interface RepoId {
  owner: string;
  repo: string;
}

export type AuthMode = 'graphql-pat' | 'rest-public';

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: number; // Unix epoch ms
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'SSO_REQUIRED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND_OR_PRIVATE'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  ssoUrl?: string;
  rateLimit?: RateLimitInfo;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface BranchRef {
  name: string;
  sha: string;
  isDefault: boolean;
  committedDate?: string;
  isLoaded: boolean;
  hasMore: boolean;
  cursor: string | null;
  nextPage?: number;
}

export interface TagRef {
  name: string;
  sha: string;
}

export interface CommitNode {
  sha: string;
  shortSha: string;
  message: string;
  subject: string;
  body: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorLogin?: string;
  authorAvatarUrl?: string;
  authoredDate: string;
  committedDate: string;
  htmlUrl: string;
}

export type CommitFileStatus =
  | 'added'
  | 'modified'
  | 'removed'
  | 'renamed'
  | 'copied'
  | 'changed'
  | 'unchanged';

export interface CommitFile {
  filename: string;
  previousFilename?: string;
  status: CommitFileStatus;
  additions: number;
  deletions: number;
  changes: number;
  blobUrl?: string;
}

export interface CommitDetail extends CommitNode {
  stats: {
    additions: number;
    deletions: number;
    total: number;
  };
  files: CommitFile[];
}

export interface RepoGraphSnapshot {
  repo: RepoId;
  defaultBranch: string;
  isPrivate: boolean;
  authMode: AuthMode;
  branches: BranchRef[];
  tags: TagRef[];
  commits: Record<string, CommitNode>;
  hasMoreBranches: boolean;
  branchesCursor: string | null;
  nextBranchesPage?: number;
  rateLimit?: RateLimitInfo;
  loadedBranchCount: number;
  totalBranchLimitNote?: string;
}

export interface PatVerificationResult {
  login: string;
  name: string | null;
  avatarUrl: string;
  scopes: string[];
  rateLimit?: RateLimitInfo;
}
