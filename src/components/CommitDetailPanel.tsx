import React, { useState } from 'react';
import type { CommitDetail, CommitFileStatus } from '@/types/git';
import type { GraphRow } from '@/graph/layout';
import { getLaneColor } from '@/graph/colors';
import { formatAbsoluteDate, formatRelativeDate } from '@/utils/date';
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  TagIcon,
  XIcon,
} from './Icons';

interface CommitDetailPanelProps {
  row: GraphRow;
  detail: CommitDetail | null;
  loading: boolean;
  error: string | null;
  loadedShas: Set<string>;
  repoOwner: string;
  repoName: string;
  onSelectParent: (sha: string) => void;
  onClose: () => void;
}

function statusLetter(status: CommitFileStatus): string {
  switch (status) {
    case 'added':
      return 'A';
    case 'removed':
      return 'D';
    case 'renamed':
      return 'R';
    case 'copied':
      return 'C';
    default:
      return 'M';
  }
}

export const CommitDetailPanel: React.FC<CommitDetailPanelProps> = ({
  row,
  detail,
  loading,
  error,
  loadedShas,
  repoOwner,
  repoName,
  onSelectParent,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const { commit } = row;

  const handleCopySha = () => {
    void navigator.clipboard.writeText(commit.sha).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <aside className="gbg-detail-panel" aria-label="Commit details">
      <div className="gbg-detail-header">
        <div className="gbg-sha-wrap">
          <button
            type="button"
            className="gbg-sha-btn"
            onClick={handleCopySha}
            title={`Copy full SHA: ${commit.sha}`}
          >
            <span>{commit.shortSha}</span>
            {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          </button>
          <a
            href={commit.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="gbg-btn"
            style={{ height: 26, padding: '0 8px', fontSize: 12, textDecoration: 'none' }}
          >
            <span>View on GitHub</span>
            <ExternalLinkIcon size={12} />
          </a>
        </div>

        <button
          type="button"
          className="gbg-btn gbg-btn-icon"
          style={{ height: 26 }}
          onClick={onClose}
          aria-label="Close commit detail panel"
        >
          <XIcon size={14} />
        </button>
      </div>

      <div className="gbg-detail-body">
        <h3 className="gbg-detail-subject">{commit.subject || '(no commit message)'}</h3>

        {commit.body && (
          <pre className="gbg-detail-message-body">{commit.body}</pre>
        )}

        {(row.branches.length > 0 || row.tags.length > 0) && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 5,
              marginBottom: 12,
            }}
          >
            {row.branches.map((b) => (
              <span
                key={`b-${b.name}`}
                className={`gbg-ref-pill gbg-ref-branch ${b.isDefault ? 'gbg-ref-branch-default' : ''}`}
                style={
                  b.isDefault
                    ? { background: getLaneColor(row.colorIndex) }
                    : undefined
                }
              >
                <GitBranchIcon size={11} />
                <span>{b.name}</span>
              </span>
            ))}
            {row.tags.map((t) => (
              <span key={`t-${t.name}`} className="gbg-ref-pill gbg-ref-tag">
                <TagIcon size={11} />
                <span>{t.name}</span>
              </span>
            ))}
          </div>
        )}

        <div className="gbg-detail-meta">
          <div className="gbg-detail-meta-row">
            {commit.authorAvatarUrl ? (
              <img
                src={commit.authorAvatarUrl}
                alt=""
                className="gbg-avatar"
              />
            ) : (
              <span className="gbg-avatar-fallback">
                {commit.authorName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <strong style={{ color: 'var(--gbg-fg)' }}>{commit.authorName}</strong>
            {commit.authorLogin && <span>@{commit.authorLogin}</span>}
          </div>

          <div className="gbg-detail-meta-row">
            <span>Committed {formatRelativeDate(commit.committedDate)}</span>
            <span>({formatAbsoluteDate(commit.committedDate)})</span>
          </div>

          <div className="gbg-detail-meta-row">
            <span>
              {commit.parents.length === 0
                ? 'Root commit (no parents)'
                : commit.parents.length === 1
                  ? 'Parent:'
                  : `Parents (${commit.parents.length}):`}
            </span>
            {commit.parents.map((parentSha) => {
              const inGraph = loadedShas.has(parentSha);
              if (inGraph) {
                return (
                  <button
                    key={parentSha}
                    type="button"
                    className="gbg-parent-chip"
                    onClick={() => onSelectParent(parentSha)}
                    title="Jump to parent commit in graph"
                  >
                    {parentSha.slice(0, 7)}
                  </button>
                );
              }
              return (
                <a
                  key={parentSha}
                  href={`https://github.com/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/commit/${parentSha}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gbg-parent-chip"
                  title="Open parent commit on GitHub (not currently loaded in graph)"
                >
                  {parentSha.slice(0, 7)}
                </a>
              );
            })}
          </div>
        </div>

        {/* Changed files section */}
        {loading && (
          <div className="gbg-center-state" style={{ padding: '24px 12px' }}>
            <div className="gbg-spinner" />
            <span style={{ fontSize: 12.5 }}>Loading changed files...</span>
          </div>
        )}

        {error && !loading && (
          <div className="gbg-banner gbg-banner-danger" style={{ marginBottom: 0 }}>
            <span>{error}</span>
          </div>
        )}

        {detail && !loading && (
          <div>
            <div className="gbg-stats-bar">
              <span>
                {detail.files.length}{' '}
                {detail.files.length === 1 ? 'file' : 'files'} changed
              </span>
              <span className="gbg-stat-add">+{detail.stats.additions}</span>
              <span className="gbg-stat-del">-{detail.stats.deletions}</span>
            </div>

            {detail.files.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--gbg-fg-muted)' }}>
                No file changes reported for this commit.
              </div>
            ) : (
              <div className="gbg-files-list">
                {detail.files.map((file) => {
                  const href =
                    file.blobUrl ||
                    `${commit.htmlUrl}`;
                  const label = file.previousFilename
                    ? `${file.previousFilename} → ${file.filename}`
                    : file.filename;
                  return (
                    <a
                      key={file.filename}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gbg-file-item"
                      title={label}
                    >
                      <span
                        className={`gbg-file-status gbg-file-status-${file.status}`}
                      >
                        {statusLetter(file.status)}
                      </span>
                      <span className="gbg-file-name">{label}</span>
                      <span className="gbg-file-diff">
                        {file.additions > 0 && (
                          <span className="gbg-stat-add">+{file.additions}</span>
                        )}
                        {file.deletions > 0 && (
                          <span className="gbg-stat-del">-{file.deletions}</span>
                        )}
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
