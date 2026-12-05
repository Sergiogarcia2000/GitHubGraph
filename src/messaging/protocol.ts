import { browser } from 'wxt/browser';
import type {
  ApiResult,
  BranchRef,
  CommitDetail,
  CommitNode,
  PatVerificationResult,
  RateLimitInfo,
  RepoGraphSnapshot,
  RepoId,
} from '@/types/git';

export interface LoadInitialGraphRequest {
  type: 'LOAD_INITIAL_GRAPH';
  repo: RepoId;
  branchLimit?: number;
  commitsPerBranch?: number;
}

export interface LoadMoreCommitsRequest {
  type: 'LOAD_MORE_COMMITS';
  repo: RepoId;
  branches: Array<{
    name: string;
    cursor: string | null;
    nextPage?: number;
  }>;
  commitsPerBranch?: number;
}

export interface LoadSpecificBranchesRequest {
  type: 'LOAD_SPECIFIC_BRANCHES';
  repo: RepoId;
  branchNames: string[];
  commitsPerBranch?: number;
}

export interface LoadMoreBranchesCatalogRequest {
  type: 'LOAD_MORE_BRANCHES_CATALOG';
  repo: RepoId;
  cursor: string | null;
  nextPage?: number;
  defaultBranch: string;
}

export interface LoadCommitDetailRequest {
  type: 'LOAD_COMMIT_DETAIL';
  repo: RepoId;
  sha: string;
}

export interface TestPatRequest {
  type: 'TEST_PAT';
  pat?: string;
}

export type BackgroundRequest =
  | LoadInitialGraphRequest
  | LoadMoreCommitsRequest
  | LoadSpecificBranchesRequest
  | LoadMoreBranchesCatalogRequest
  | LoadCommitDetailRequest
  | TestPatRequest;

export interface BranchPaginationUpdate {
  name: string;
  cursor: string | null;
  hasMore: boolean;
  nextPage?: number;
}

export interface LoadMoreCommitsResponse {
  commits: CommitNode[];
  updatedBranches: BranchPaginationUpdate[];
  rateLimit?: RateLimitInfo;
}

export interface LoadMoreBranchesCatalogResponse {
  branches: BranchRef[];
  hasMoreBranches: boolean;
  branchesCursor: string | null;
  nextBranchesPage?: number;
  rateLimit?: RateLimitInfo;
}

export interface LoadCommitDetailResponse {
  detail: CommitDetail;
  rateLimit?: RateLimitInfo;
}

export async function sendBackgroundRequest<T>(
  request: BackgroundRequest,
): Promise<ApiResult<T>> {
  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | ApiResult<T>
      | undefined;
    if (!response || typeof response !== 'object' || !('ok' in response)) {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN',
          message: 'No response received from extension background service.',
        },
      };
    }
    return response;
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to communicate with extension background service.',
      },
    };
  }
}

export type ResponseForRequest<R extends BackgroundRequest> =
  R extends LoadInitialGraphRequest
    ? RepoGraphSnapshot
    : R extends LoadMoreCommitsRequest
      ? LoadMoreCommitsResponse
      : R extends LoadSpecificBranchesRequest
        ? LoadMoreCommitsResponse
        : R extends LoadMoreBranchesCatalogRequest
          ? LoadMoreBranchesCatalogResponse
          : R extends LoadCommitDetailRequest
            ? LoadCommitDetailResponse
            : R extends TestPatRequest
              ? PatVerificationResult
              : never;
