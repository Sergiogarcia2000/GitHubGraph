import { getSettings } from '@/storage/settings';
import type { ApiResult } from '@/types/git';
import type { BackgroundRequest } from '@/messaging/protocol';
import {
  fetchBranchHistoriesGraphQL,
  loadInitialGraphGraphQL,
  loadMoreBranchesCatalogGraphQL,
} from './github-graphql';
import {
  fetchBranchCommitsRestPublic,
  loadCommitDetailRest,
  loadInitialGraphRestPublic,
  loadMoreBranchesCatalogRestPublic,
  verifyPatRest,
} from './github-rest';

export async function handleBackgroundRequest(
  request: BackgroundRequest,
): Promise<ApiResult<unknown>> {
  const settings = await getSettings();
  const pat = settings.pat;
  const hasPat = pat.length > 0;

  switch (request.type) {
    case 'LOAD_INITIAL_GRAPH': {
      const branchLimit = request.branchLimit ?? settings.initialBranchLimit;
      const commitsPerBranch = request.commitsPerBranch ?? settings.commitsPerBranch;
      if (hasPat) {
        return loadInitialGraphGraphQL(
          pat,
          request.repo,
          branchLimit,
          commitsPerBranch,
        );
      }
      return loadInitialGraphRestPublic(
        request.repo,
        branchLimit,
        commitsPerBranch,
      );
    }

    case 'LOAD_MORE_COMMITS': {
      const commitsPerBranch = request.commitsPerBranch ?? settings.commitsPerBranch;
      if (hasPat) {
        return fetchBranchHistoriesGraphQL(
          pat,
          request.repo,
          request.branches.map((b) => ({ name: b.name, cursor: b.cursor })),
          commitsPerBranch,
        );
      }
      return fetchBranchCommitsRestPublic(
        request.repo,
        request.branches.map((b) => ({ name: b.name, nextPage: b.nextPage ?? 2 })),
        commitsPerBranch,
      );
    }

    case 'LOAD_SPECIFIC_BRANCHES': {
      const commitsPerBranch = request.commitsPerBranch ?? settings.commitsPerBranch;
      if (hasPat) {
        return fetchBranchHistoriesGraphQL(
          pat,
          request.repo,
          request.branchNames.map((name) => ({ name, cursor: null })),
          commitsPerBranch,
        );
      }
      return fetchBranchCommitsRestPublic(
        request.repo,
        request.branchNames.map((name) => ({ name, nextPage: 1 })),
        commitsPerBranch,
      );
    }

    case 'LOAD_MORE_BRANCHES_CATALOG': {
      if (hasPat) {
        return loadMoreBranchesCatalogGraphQL(
          pat,
          request.repo,
          request.cursor,
          request.defaultBranch,
        );
      }
      return loadMoreBranchesCatalogRestPublic(
        request.repo,
        request.nextPage ?? 2,
        request.defaultBranch,
      );
    }

    case 'LOAD_COMMIT_DETAIL': {
      return loadCommitDetailRest(
        request.repo,
        request.sha,
        hasPat ? pat : undefined,
      );
    }

    case 'TEST_PAT': {
      const tokenToTest = request.pat !== undefined ? request.pat : pat;
      return verifyPatRest(tokenToTest);
    }

    default: {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN',
          message: 'Unsupported background request type.',
        },
      };
    }
  }
}
