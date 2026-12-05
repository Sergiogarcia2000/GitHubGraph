import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ApiError,
  CommitDetail,
  RepoGraphSnapshot,
  RepoId,
} from '@/types/git';
import {
  sendBackgroundRequest,
  type LoadCommitDetailResponse,
  type LoadMoreBranchesCatalogResponse,
  type LoadMoreCommitsResponse,
} from '@/messaging/protocol';
import {
  DEFAULT_SETTINGS,
  getSettings,
  subscribeSettings,
  type ExtensionSettings,
} from '@/storage/settings';
import { computeGraphLayout } from '@/graph/layout';
import { extractAuthorOptions, filterGraphRows } from '@/graph/filter';
import { getLaneColor } from '@/graph/colors';
import { formatAbsoluteDate, formatRelativeDate } from '@/utils/date';
import { GraphCell, getGraphColumnWidth } from './GraphCell';
import { BranchSelector } from './BranchSelector';
import { CommitDetailPanel } from './CommitDetailPanel';
import { SettingsModal } from './SettingsModal';
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  GearIcon,
  GitBranchIcon,
  GitMergeIcon,
  KeyIcon,
  RefreshIcon,
  SearchIcon,
  TagIcon,
  XIcon,
} from './Icons';

interface GraphAppProps {
  repo: RepoId;
}

export const GraphApp: React.FC<GraphAppProps> = ({ repo }) => {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [snapshot, setSnapshot] = useState<RepoGraphSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingSpecific, setLoadingSpecific] = useState(false);
  const [loadingBranchCatalog, setLoadingBranchCatalog] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [actionError, setActionError] = useState<ApiError | null>(null);

  // Filters & view options
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [authorFilter, setAuthorFilter] = useState('');
  const [showTags, setShowTags] = useState(true);
  const [firstParentOnly, setFirstParentOnly] = useState(false);
  const [dismissedPublicNote, setDismissedPublicNote] = useState(false);

  // Detail panel & modal state
  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, CommitDetail>>({});
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [copiedSha, setCopiedSha] = useState<string | null>(null);

  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const repoKey = `${repo.owner}/${repo.repo}`;

  const fetchInitialGraph = useCallback(
    async (overrideSettings?: ExtensionSettings) => {
      setLoading(true);
      setError(null);
      setActionError(null);
      setSelectedSha(null);
      setSelectedBranches([]);
      setAuthorFilter('');
      setSearchQuery('');

      const activeSettings = overrideSettings ?? (await getSettings());
      setSettings(activeSettings);
      setShowTags(activeSettings.showTagsDefault);
      setFirstParentOnly(activeSettings.firstParentDefault);

      const res = await sendBackgroundRequest<RepoGraphSnapshot>({
        type: 'LOAD_INITIAL_GRAPH',
        repo,
        branchLimit: activeSettings.initialBranchLimit,
        commitsPerBranch: activeSettings.commitsPerBranch,
      });

      if (res.ok) {
        setSnapshot(res.data);
      } else {
        setSnapshot(null);
        setError(res.error);
      }
      setLoading(false);
    },
    [repo],
  );

  // Load on mount or repo change
  useEffect(() => {
    setDetailCache({});
    setDismissedPublicNote(false);
    void fetchInitialGraph();
  }, [repoKey, fetchInitialGraph]);

  // Reload automatically if settings (e.g. PAT from popup) change
  useEffect(() => {
    return subscribeSettings((nextSettings) => {
      setSettings((prev) => {
        const patChanged = prev.pat !== nextSettings.pat;
        const limitsChanged =
          prev.initialBranchLimit !== nextSettings.initialBranchLimit ||
          prev.commitsPerBranch !== nextSettings.commitsPerBranch;
        if (patChanged || limitsChanged) {
          void fetchInitialGraph(nextSettings);
        }
        return nextSettings;
      });
    });
  }, [fetchInitialGraph]);

  // Load commit detail when selecting a commit
  useEffect(() => {
    if (!selectedSha) {
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    if (detailCache[selectedSha]) {
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);

    void sendBackgroundRequest<LoadCommitDetailResponse>({
      type: 'LOAD_COMMIT_DETAIL',
      repo,
      sha: selectedSha,
    }).then((res) => {
      if (cancelled) return;
      setDetailLoading(false);
      if (res.ok) {
        setDetailCache((prev) => ({ ...prev, [selectedSha]: res.data.detail }));
        if (res.data.rateLimit) {
          setSnapshot((prev) =>
            prev ? { ...prev, rateLimit: res.data.rateLimit } : prev,
          );
        }
      } else {
        setDetailError(res.error.message);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedSha, detailCache, repo]);

  // Compute DAG layout
  const layout = useMemo(() => {
    if (!snapshot) return { rows: [], maxLanes: 1 };
    return computeGraphLayout(
      snapshot.commits,
      snapshot.branches,
      snapshot.tags,
      {
        selectedBranches,
        firstParentOnly,
        showTags,
        defaultBranch: snapshot.defaultBranch,
      },
    );
  }, [snapshot, selectedBranches, firstParentOnly, showTags]);

  // Authors dropdown options derived from current graph rows
  const authorOptions = useMemo(
    () => extractAuthorOptions(layout.rows),
    [layout.rows],
  );

  // Quick search & author filter
  const { rows: displayedRows, isFiltered } = useMemo(
    () =>
      filterGraphRows(layout.rows, {
        query: searchQuery,
        author: authorFilter,
      }),
    [layout.rows, searchQuery, authorFilter],
  );

  const loadedShas = useMemo(() => {
    const s = new Set<string>();
    for (const r of layout.rows) s.add(r.commit.sha);
    return s;
  }, [layout.rows]);

  const selectedRow = useMemo(
    () =>
      selectedSha
        ? layout.rows.find((r) => r.commit.sha === selectedSha) ?? null
        : null,
    [layout.rows, selectedSha],
  );

  // Determine which branches have more commits to paginate
  const branchesWithMore = useMemo(() => {
    if (!snapshot) return [];
    const pool =
      selectedBranches.length > 0
        ? snapshot.branches.filter((b) => selectedBranches.includes(b.name))
        : snapshot.branches.filter((b) => b.isLoaded);
    return pool.filter((b) => b.isLoaded && b.hasMore);
  }, [snapshot, selectedBranches]);

  const handleToggleBranch = async (branchName: string) => {
    if (!snapshot) return;

    const alreadySelected = selectedBranches.includes(branchName);
    if (alreadySelected) {
      setSelectedBranches((prev) => prev.filter((n) => n !== branchName));
      return;
    }

    const branchObj = snapshot.branches.find((b) => b.name === branchName);
    setSelectedBranches((prev) => [...prev, branchName]);

    // If this branch's commits haven't been fetched yet, fetch them on demand!
    if (branchObj && !branchObj.isLoaded) {
      setLoadingSpecific(true);
      setActionError(null);
      const res = await sendBackgroundRequest<LoadMoreCommitsResponse>({
        type: 'LOAD_SPECIFIC_BRANCHES',
        repo,
        branchNames: [branchName],
        commitsPerBranch: settings.commitsPerBranch,
      });
      setLoadingSpecific(false);

      if (res.ok) {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nextCommits = { ...prev.commits };
          for (const c of res.data.commits) {
            nextCommits[c.sha] = c;
          }
          const updateMap = new Map(
            res.data.updatedBranches.map((u) => [u.name, u]),
          );
          const nextBranches = prev.branches.map((b) => {
            const u = updateMap.get(b.name);
            if (!u) return b;
            return {
              ...b,
              isLoaded: true,
              cursor: u.cursor,
              hasMore: u.hasMore,
              nextPage: u.nextPage,
            };
          });
          return {
            ...prev,
            commits: nextCommits,
            branches: nextBranches,
            loadedBranchCount: nextBranches.filter((b) => b.isLoaded).length,
            rateLimit: res.data.rateLimit ?? prev.rateLimit,
          };
        });
      } else {
        setActionError(res.error);
      }
    }
  };

  const handleLoadMoreCommits = async () => {
    if (!snapshot || branchesWithMore.length === 0 || loadingMore) return;
    setLoadingMore(true);
    setActionError(null);

    // Cap batch size in public REST mode to preserve rate limit
    const batch =
      snapshot.authMode === 'rest-public'
        ? branchesWithMore.slice(0, 6)
        : branchesWithMore.slice(0, 30);

    const res = await sendBackgroundRequest<LoadMoreCommitsResponse>({
      type: 'LOAD_MORE_COMMITS',
      repo,
      branches: batch.map((b) => ({
        name: b.name,
        cursor: b.cursor,
        nextPage: b.nextPage,
      })),
      commitsPerBranch: settings.commitsPerBranch,
    });

    setLoadingMore(false);

    if (res.ok) {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const nextCommits = { ...prev.commits };
        for (const c of res.data.commits) {
          nextCommits[c.sha] = c;
        }
        const updateMap = new Map(
          res.data.updatedBranches.map((u) => [u.name, u]),
        );
        const nextBranches = prev.branches.map((b) => {
          const u = updateMap.get(b.name);
          if (!u) return b;
          return {
            ...b,
            cursor: u.cursor,
            hasMore: u.hasMore,
            nextPage: u.nextPage,
          };
        });
        return {
          ...prev,
          commits: nextCommits,
          branches: nextBranches,
          rateLimit: res.data.rateLimit ?? prev.rateLimit,
        };
      });
    } else {
      setActionError(res.error);
    }
  };

  const handleLoadMoreBranchesCatalog = async () => {
    if (!snapshot || !snapshot.hasMoreBranches || loadingBranchCatalog) return;
    setLoadingBranchCatalog(true);
    setActionError(null);

    const res = await sendBackgroundRequest<LoadMoreBranchesCatalogResponse>({
      type: 'LOAD_MORE_BRANCHES_CATALOG',
      repo,
      cursor: snapshot.branchesCursor,
      nextPage: snapshot.nextBranchesPage,
      defaultBranch: snapshot.defaultBranch,
    });

    setLoadingBranchCatalog(false);

    if (res.ok) {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const existingNames = new Set(prev.branches.map((b) => b.name));
        const additions = res.data.branches.filter(
          (b) => !existingNames.has(b.name),
        );
        return {
          ...prev,
          branches: [...prev.branches, ...additions],
          hasMoreBranches: res.data.hasMoreBranches,
          branchesCursor: res.data.branchesCursor,
          nextBranchesPage: res.data.nextBranchesPage,
          rateLimit: res.data.rateLimit ?? prev.rateLimit,
        };
      });
    } else {
      setActionError(res.error);
    }
  };

  const handleCopySha = (e: React.MouseEvent, sha: string) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(sha).then(() => {
      setCopiedSha(sha);
      window.setTimeout(() => {
        setCopiedSha((curr) => (curr === sha ? null : curr));
      }, 1400);
    });
  };

  const handleJumpToCommit = (sha: string) => {
    setSelectedSha(sha);
    const el = rowRefs.current.get(sha);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const graphColWidth = isFiltered
    ? 40
    : getGraphColumnWidth(layout.maxLanes);

  const renderErrorBanner = (err: ApiError, isBlocking: boolean) => (
    <div
      className={`gbg-banner ${
        err.code === 'SSO_REQUIRED' || err.code === 'RATE_LIMITED'
          ? 'gbg-banner-warning'
          : 'gbg-banner-danger'
      }`}
    >
      <div className="gbg-banner-content">
        <AlertIcon size={16} />
        <span>{err.message}</span>
      </div>
      <div className="gbg-banner-actions">
        {err.code === 'SSO_REQUIRED' && err.ssoUrl && (
          <a
            href={err.ssoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="gbg-btn gbg-btn-primary"
            style={{ textDecoration: 'none' }}
          >
            <span>Authorize SSO</span>
            <ExternalLinkIcon size={12} />
          </a>
        )}
        {(err.code === 'NOT_FOUND_OR_PRIVATE' ||
          err.code === 'UNAUTHORIZED' ||
          err.code === 'RATE_LIMITED') && (
          <button
            type="button"
            className="gbg-btn gbg-btn-primary"
            onClick={() => setSettingsOpen(true)}
          >
            <KeyIcon size={13} />
            <span>Configure PAT</span>
          </button>
        )}
        <button
          type="button"
          className="gbg-btn"
          onClick={() =>
            isBlocking ? void fetchInitialGraph() : setActionError(null)
          }
        >
          {isBlocking ? 'Retry' : 'Dismiss'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="gbg-app">
      {/* Toolbar */}
      <div className="gbg-toolbar">
        {snapshot && (
          <BranchSelector
            branches={snapshot.branches}
            selectedBranches={selectedBranches}
            hasMoreBranches={snapshot.hasMoreBranches}
            loadingBranchNames={loadingBranchCatalog}
            loadingSpecificBranches={loadingSpecific}
            onToggleBranch={(name) => void handleToggleBranch(name)}
            onClearSelection={() => setSelectedBranches([])}
            onLoadMoreBranchesCatalog={() => void handleLoadMoreBranchesCatalog()}
          />
        )}

        <div className="gbg-input-wrap">
          <span className="gbg-input-icon">
            <SearchIcon size={14} />
          </span>
          <input
            type="text"
            className="gbg-input"
            placeholder="Filter by message, author, SHA, or ref..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Filter commits"
          />
          {searchQuery && (
            <button
              type="button"
              className="gbg-input-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <XIcon size={13} />
            </button>
          )}
        </div>

        <select
          className="gbg-select"
          value={authorFilter}
          onChange={(e) => setAuthorFilter(e.target.value)}
          aria-label="Filter by author"
          disabled={!snapshot || authorOptions.length === 0}
        >
          <option value="">All authors ({authorOptions.length})</option>
          {authorOptions.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label} ({a.count})
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`gbg-btn ${showTags ? 'gbg-btn-active' : ''}`}
          onClick={() => setShowTags((v) => !v)}
          title="Show or hide tag badges on commits"
        >
          <TagIcon size={13} />
          <span>Tags</span>
        </button>

        <button
          type="button"
          className={`gbg-btn ${firstParentOnly ? 'gbg-btn-active' : ''}`}
          onClick={() => setFirstParentOnly((v) => !v)}
          title="Follow only the first parent commit upon seeing a merge commit"
        >
          <GitMergeIcon size={13} />
          <span>First-parent</span>
        </button>

        <div className="gbg-toolbar-spacer" />

        {snapshot && (
          <span
            className="gbg-status-pill"
            title={
              snapshot.rateLimit
                ? `GitHub API rate limit: ${snapshot.rateLimit.remaining}/${snapshot.rateLimit.limit} remaining`
                : undefined
            }
          >
            <span
              className={`gbg-status-dot ${
                snapshot.authMode === 'graphql-pat'
                  ? 'gbg-status-dot-pat'
                  : 'gbg-status-dot-public'
              }`}
            />
            <span>
              {snapshot.authMode === 'graphql-pat' ? 'GraphQL' : 'Public REST'}
              {snapshot.rateLimit ? ` · ${snapshot.rateLimit.remaining}` : ''}
            </span>
          </span>
        )}

        <button
          type="button"
          className="gbg-btn gbg-btn-icon"
          onClick={() => void fetchInitialGraph()}
          disabled={loading}
          title="Refresh commit graph"
          aria-label="Refresh commit graph"
        >
          <RefreshIcon size={14} />
        </button>

        <button
          type="button"
          className="gbg-btn"
          onClick={() => setSettingsOpen(true)}
          title="Configure Personal Access Token and preferences"
        >
          <GearIcon size={14} />
          <span>Settings</span>
        </button>
      </div>

      {/* Banners */}
      {error && renderErrorBanner(error, true)}
      {actionError && renderErrorBanner(actionError, false)}

      {snapshot?.totalBranchLimitNote && !dismissedPublicNote && (
        <div className="gbg-banner gbg-banner-warning">
          <div className="gbg-banner-content">
            <KeyIcon size={15} />
            <span>{snapshot.totalBranchLimitNote}</span>
          </div>
          <div className="gbg-banner-actions">
            <button
              type="button"
              className="gbg-btn gbg-btn-primary"
              onClick={() => setSettingsOpen(true)}
            >
              Add PAT
            </button>
            <button
              type="button"
              className="gbg-btn"
              onClick={() => setDismissedPublicNote(true)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="gbg-table-card">
          <div className="gbg-center-state">
            <div className="gbg-spinner" />
            <div>
              Loading commit graph for{' '}
              <strong>
                {repo.owner}/{repo.repo}
              </strong>
              ...
            </div>
          </div>
        </div>
      ) : snapshot ? (
        <div className="gbg-workspace">
          <div className="gbg-table-card">
            <div className="gbg-table-scroll">
              <table className="gbg-table">
                <colgroup>
                  <col style={{ width: graphColWidth }} />
                  <col />
                  <col style={{ width: 175 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 96 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={{ paddingLeft: 12 }}>Graph</th>
                    <th>Commit</th>
                    <th>Author</th>
                    <th>SHA</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedRows.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <div className="gbg-center-state">
                          <span>
                            {isFiltered
                              ? 'No commits match your active filters.'
                              : 'No commits found in this repository.'}
                          </span>
                          {isFiltered && (
                            <button
                              type="button"
                              className="gbg-btn"
                              onClick={() => {
                                setSearchQuery('');
                                setAuthorFilter('');
                              }}
                            >
                              Reset filters
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    displayedRows.map((row) => {
                      const { commit } = row;
                      const isSelected = selectedSha === commit.sha;
                      const laneColor = getLaneColor(row.colorIndex);
                      return (
                        <tr
                          key={commit.sha}
                          ref={(el) => {
                            if (el) rowRefs.current.set(commit.sha, el);
                            else rowRefs.current.delete(commit.sha);
                          }}
                          className={`gbg-row ${isSelected ? 'gbg-row-selected' : ''}`}
                          onClick={() => setSelectedSha(commit.sha)}
                        >
                          <td className="gbg-cell-graph">
                            <GraphCell
                              row={row}
                              maxLanes={layout.maxLanes}
                              isFiltered={isFiltered}
                            />
                          </td>

                          <td className="gbg-cell-commit">
                            <div className="gbg-commit-line">
                              {(row.branches.length > 0 || row.tags.length > 0) && (
                                <span className="gbg-refs-group">
                                  {row.branches.map((b) => (
                                    <span
                                      key={`b-${b.name}`}
                                      className={`gbg-ref-pill gbg-ref-branch ${
                                        b.isDefault
                                          ? 'gbg-ref-branch-default'
                                          : ''
                                      }`}
                                      style={
                                        b.isDefault
                                          ? { background: laneColor }
                                          : { borderColor: laneColor }
                                      }
                                      title={`Branch: ${b.name}`}
                                    >
                                      <GitBranchIcon size={11} />
                                      <span>{b.name}</span>
                                    </span>
                                  ))}
                                  {row.tags.map((t) => (
                                    <span
                                      key={`t-${t.name}`}
                                      className="gbg-ref-pill gbg-ref-tag"
                                      title={`Tag: ${t.name}`}
                                    >
                                      <TagIcon size={10} />
                                      <span>{t.name}</span>
                                    </span>
                                  ))}
                                </span>
                              )}

                              {row.isMerge && (
                                <span
                                  className="gbg-merge-badge"
                                  title="Merge commit"
                                >
                                  <GitMergeIcon size={13} />
                                </span>
                              )}

                              <span
                                className="gbg-commit-subject"
                                title={commit.subject}
                              >
                                {commit.subject || '(no commit message)'}
                              </span>
                            </div>
                          </td>

                          <td>
                            <div
                              className="gbg-author"
                              title={
                                commit.authorLogin
                                  ? `${commit.authorName} (@${commit.authorLogin})`
                                  : commit.authorName
                              }
                            >
                              {commit.authorAvatarUrl ? (
                                <img
                                  src={commit.authorAvatarUrl}
                                  alt=""
                                  className="gbg-avatar"
                                  loading="lazy"
                                />
                              ) : (
                                <span className="gbg-avatar-fallback">
                                  {commit.authorName.slice(0, 1).toUpperCase()}
                                </span>
                              )}
                              <span className="gbg-author-name">
                                {commit.authorName}
                              </span>
                            </div>
                          </td>

                          <td>
                            <button
                              type="button"
                              className="gbg-sha-btn"
                              onClick={(e) => handleCopySha(e, commit.sha)}
                              title={`Copy full SHA: ${commit.sha}`}
                            >
                              <span>{commit.shortSha}</span>
                              {copiedSha === commit.sha ? (
                                <CheckIcon size={11} />
                              ) : (
                                <CopyIcon size={11} />
                              )}
                            </button>
                          </td>

                          <td>
                            <span
                              className="gbg-date"
                              title={formatAbsoluteDate(commit.committedDate)}
                            >
                              {formatRelativeDate(commit.committedDate)}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="gbg-table-footer">
              <span>
                Showing <strong>{displayedRows.length}</strong>
                {isFiltered ? ` of ${layout.rows.length}` : ''} commits across{' '}
                <strong>
                  {selectedBranches.length > 0
                    ? selectedBranches.length
                    : snapshot.loadedBranchCount}
                </strong>{' '}
                {snapshot.loadedBranchCount === 1 ? 'branch' : 'branches'}
                {snapshot.branches.length > snapshot.loadedBranchCount &&
                selectedBranches.length === 0
                  ? ` (${snapshot.branches.length} total in catalog)`
                  : ''}
              </span>

              {branchesWithMore.length > 0 && (
                <button
                  type="button"
                  className="gbg-btn"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreCommits()}
                >
                  {loadingMore ? (
                    <>
                      <span className="gbg-spinner gbg-spinner-sm" />
                      <span>Loading more...</span>
                    </>
                  ) : (
                    <span>Load more commits</span>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Right Slide-Over Commit Detail Panel */}
          {selectedRow && (
            <CommitDetailPanel
              row={selectedRow}
              detail={detailCache[selectedRow.commit.sha] ?? null}
              loading={detailLoading}
              error={detailError}
              loadedShas={loadedShas}
              repoOwner={repo.owner}
              repoName={repo.repo}
              onSelectParent={handleJumpToCommit}
              onClose={() => setSelectedSha(null)}
            />
          )}
        </div>
      ) : null}

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          onSaved={(saved) => {
            setSettings(saved);
            void fetchInitialGraph(saved);
          }}
        />
      )}
    </div>
  );
};
