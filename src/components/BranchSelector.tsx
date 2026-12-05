import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BranchRef } from '@/types/git';
import {
  CheckIcon,
  ChevronDownIcon,
  GitBranchIcon,
  SearchIcon,
  XIcon,
} from './Icons';

interface BranchSelectorProps {
  branches: BranchRef[];
  selectedBranches: string[];
  hasMoreBranches: boolean;
  loadingBranchNames: boolean;
  loadingSpecificBranches: boolean;
  onToggleBranch: (branchName: string) => void;
  onClearSelection: () => void;
  onLoadMoreBranchesCatalog: () => void;
}

export const BranchSelector: React.FC<BranchSelectorProps> = ({
  branches,
  selectedBranches,
  hasMoreBranches,
  loadingBranchNames,
  loadingSpecificBranches,
  onToggleBranch,
  onClearSelection,
  onLoadMoreBranchesCatalog,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const loadedCount = useMemo(
    () => branches.filter((b) => b.isLoaded).length,
    [branches],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) => b.name.toLowerCase().includes(q));
  }, [branches, search]);

  const buttonLabel = useMemo(() => {
    if (selectedBranches.length === 0) {
      return `All branches (${loadedCount}/${branches.length})`;
    }
    if (selectedBranches.length === 1) {
      return selectedBranches[0];
    }
    return `${selectedBranches.length} branches selected`;
  }, [selectedBranches, loadedCount, branches.length]);

  return (
    <div className="gbg-dropdown" ref={wrapRef}>
      <button
        type="button"
        className={`gbg-btn ${selectedBranches.length > 0 ? 'gbg-btn-active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <GitBranchIcon size={14} />
        <span
          style={{
            maxWidth: 200,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {buttonLabel}
        </span>
        {loadingSpecificBranches ? (
          <span className="gbg-spinner gbg-spinner-sm" />
        ) : (
          <ChevronDownIcon size={13} />
        )}
      </button>

      {open && (
        <div className="gbg-popover" role="dialog" aria-label="Filter branches">
          <div className="gbg-popover-header">
            <span>Filter branches</span>
            {selectedBranches.length > 0 && (
              <button
                type="button"
                className="gbg-btn"
                style={{ height: 22, padding: '0 7px', fontSize: 11 }}
                onClick={onClearSelection}
              >
                Show all
              </button>
            )}
          </div>

          <div className="gbg-popover-search">
            <div className="gbg-input-wrap" style={{ minWidth: 0, maxWidth: '100%' }}>
              <span className="gbg-input-icon">
                <SearchIcon size={13} />
              </span>
              <input
                type="text"
                className="gbg-input"
                placeholder="Find a branch..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
              />
              {search && (
                <button
                  type="button"
                  className="gbg-input-clear"
                  onClick={() => setSearch('')}
                  aria-label="Clear branch search"
                >
                  <XIcon size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="gbg-popover-list">
            {filtered.length === 0 ? (
              <div
                style={{
                  padding: '20px 12px',
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--gbg-fg-muted)',
                }}
              >
                No matching branches
              </div>
            ) : (
              filtered.map((branch) => {
                const isSelected = selectedBranches.includes(branch.name);
                return (
                  <button
                    key={branch.name}
                    type="button"
                    className="gbg-popover-item"
                    onClick={() => onToggleBranch(branch.name)}
                    title={branch.name}
                  >
                    <span
                      style={{
                        width: 14,
                        display: 'inline-flex',
                        justifyContent: 'center',
                        color: isSelected
                          ? 'var(--gbg-fg-accent)'
                          : 'transparent',
                        flexShrink: 0,
                      }}
                    >
                      <CheckIcon size={13} />
                    </span>
                    <span className="gbg-popover-item-name">{branch.name}</span>
                    {branch.isDefault && (
                      <span className="gbg-popover-badge">default</span>
                    )}
                    {!branch.isLoaded && (
                      <span
                        className="gbg-popover-badge"
                        title="Not yet loaded — click to fetch commits for this branch"
                      >
                        fetch
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="gbg-popover-footer">
            <span style={{ fontSize: 11.5, color: 'var(--gbg-fg-muted)' }}>
              {loadedCount} of {branches.length} loaded
            </span>
            {hasMoreBranches && (
              <button
                type="button"
                className="gbg-btn"
                style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
                disabled={loadingBranchNames}
                onClick={onLoadMoreBranchesCatalog}
              >
                {loadingBranchNames ? 'Loading...' : 'Load more branches'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
