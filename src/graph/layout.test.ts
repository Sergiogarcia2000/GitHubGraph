import { describe, expect, it } from 'vitest';
import type { BranchRef, CommitNode, TagRef } from '@/types/git';
import { computeGraphLayout, topoSortCommits } from './layout';
import { extractAuthorOptions, filterGraphRows } from './filter';

function makeCommit(
  sha: string,
  parents: string[],
  dateIso: string,
  overrides: Partial<CommitNode> = {},
): CommitNode {
  return {
    sha,
    shortSha: sha.slice(0, 7),
    message: overrides.message ?? `Commit ${sha}`,
    subject: overrides.subject ?? `Commit ${sha}`,
    body: overrides.body ?? '',
    parents,
    authorName: overrides.authorName ?? 'Alice',
    authorEmail: overrides.authorEmail ?? 'alice@example.com',
    authorLogin: overrides.authorLogin ?? 'alice',
    authoredDate: dateIso,
    committedDate: dateIso,
    htmlUrl: `https://github.com/org/repo/commit/${sha}`,
    ...overrides,
  };
}

function makeBranch(
  name: string,
  sha: string,
  isDefault = false,
): BranchRef {
  return {
    name,
    sha,
    isDefault,
    isLoaded: true,
    hasMore: false,
    cursor: null,
  };
}

describe('computeGraphLayout', () => {
  it('lays out a simple linear history on lane 0 with continuous rails', () => {
    const commits: Record<string, CommitNode> = {
      c3: makeCommit('c3', ['c2'], '2026-01-03T10:00:00Z'),
      c2: makeCommit('c2', ['c1'], '2026-01-02T10:00:00Z'),
      c1: makeCommit('c1', [], '2026-01-01T10:00:00Z'),
    };
    const branches = [makeBranch('main', 'c3', true)];
    const tags: TagRef[] = [{ name: 'v1.0.0', sha: 'c2' }];

    const layout = computeGraphLayout(commits, branches, tags, {
      selectedBranches: [],
      firstParentOnly: false,
      showTags: true,
      defaultBranch: 'main',
    });

    expect(layout.rows.map((r) => r.commit.sha)).toEqual(['c3', 'c2', 'c1']);
    expect(layout.maxLanes).toBe(1);
    expect(layout.rows[0]!.lane).toBe(0);
    expect(layout.rows[0]!.colorIndex).toBe(0);
    expect(layout.rows[0]!.topSegments).toHaveLength(0);
    expect(layout.rows[0]!.bottomSegments).toEqual([
      { fromLane: 0, toLane: 0, colorIndex: 0 },
    ]);
    expect(layout.rows[1]!.tags.map((t) => t.name)).toEqual(['v1.0.0']);
    expect(layout.rows[2]!.bottomSegments).toHaveLength(0);
  });

  it('maintains strict topological order even when a parent has a newer timestamp (clock skew)', () => {
    const commits: Record<string, CommitNode> = {
      child: makeCommit('child', ['parent'], '2026-01-01T10:00:00Z'),
      parent: makeCommit('parent', [], '2026-01-05T10:00:00Z'), // clock skew!
    };
    const sorted = topoSortCommits(
      Object.values(commits),
      new Map([
        ['child', ['parent']],
        ['parent', []],
      ]),
    );

    expect(sorted.map((c) => c.sha)).toEqual(['child', 'parent']);
  });

  it('handles branching and merging with continuous lane handoffs between adjacent rows', () => {
    // main: c1 <- c2 <- m4 (merges f3)
    // feat: c1 <- f3
    const commits: Record<string, CommitNode> = {
      m4: makeCommit('m4', ['c2', 'f3'], '2026-01-04T10:00:00Z'),
      f3: makeCommit('f3', ['c1'], '2026-01-03T10:00:00Z'),
      c2: makeCommit('c2', ['c1'], '2026-01-02T10:00:00Z'),
      c1: makeCommit('c1', [], '2026-01-01T10:00:00Z'),
    };
    const branches = [makeBranch('main', 'm4', true)];

    const layout = computeGraphLayout(commits, branches, [], {
      selectedBranches: [],
      firstParentOnly: false,
      showTags: true,
      defaultBranch: 'main',
    });

    expect(layout.rows.map((r) => r.commit.sha)).toEqual(['m4', 'f3', 'c2', 'c1']);
    expect(layout.maxLanes).toBe(2);
    expect(layout.rows[0]!.isMerge).toBe(true);
    expect(layout.rows[0]!.lane).toBe(0);
    expect(layout.rows[1]!.lane).toBe(1); // f3 on side lane
    expect(layout.rows[2]!.lane).toBe(0); // c2 on main lane
    expect(layout.rows[3]!.lane).toBe(0); // c1 converges back to main lane

    // Verify boundary continuity: every row i's bottomSegment.toLane set matches row i+1's topSegment.fromLane set
    for (let i = 0; i < layout.rows.length - 1; i++) {
      const bottomTargets = layout.rows[i]!.bottomSegments
        .map((s) => `${s.toLane}:${s.colorIndex}`)
        .sort();
      const nextTopSources = layout.rows[i + 1]!.topSegments
        .map((s) => `${s.fromLane}:${s.colorIndex}`)
        .sort();
      // Every lane carried out of row i must enter row i+1 at the exact same lane
      const uniqueBottom = Array.from(new Set(bottomTargets)).sort();
      const uniqueNextTop = Array.from(new Set(nextTopSources)).sort();
      expect(uniqueNextTop).toEqual(uniqueBottom);
    }
  });

  it('supports first-parent mode by hiding side branch commits from merges', () => {
    const commits: Record<string, CommitNode> = {
      m4: makeCommit('m4', ['c2', 'f3'], '2026-01-04T10:00:00Z'),
      f3: makeCommit('f3', ['c1'], '2026-01-03T10:00:00Z'),
      c2: makeCommit('c2', ['c1'], '2026-01-02T10:00:00Z'),
      c1: makeCommit('c1', [], '2026-01-01T10:00:00Z'),
    };
    const branches = [makeBranch('main', 'm4', true)];

    const layout = computeGraphLayout(commits, branches, [], {
      selectedBranches: [],
      firstParentOnly: true,
      showTags: true,
      defaultBranch: 'main',
    });

    expect(layout.rows.map((r) => r.commit.sha)).toEqual(['m4', 'c2', 'c1']);
    expect(layout.maxLanes).toBe(1);
  });

  it('isolates selected branches and hides tags when showTags is false', () => {
    const commits: Record<string, CommitNode> = {
      main2: makeCommit('main2', ['base'], '2026-01-03T10:00:00Z'),
      feat2: makeCommit('feat2', ['base'], '2026-01-02T10:00:00Z'),
      base: makeCommit('base', [], '2026-01-01T10:00:00Z'),
    };
    const branches = [
      makeBranch('main', 'main2', true),
      makeBranch('feature/login', 'feat2', false),
    ];
    const tags: TagRef[] = [{ name: 'v0.1', sha: 'base' }];

    const layout = computeGraphLayout(commits, branches, tags, {
      selectedBranches: ['feature/login'],
      firstParentOnly: false,
      showTags: false,
      defaultBranch: 'main',
    });

    expect(layout.rows.map((r) => r.commit.sha)).toEqual(['feat2', 'base']);
    expect(layout.rows[1]!.tags).toHaveLength(0);
  });

  it('filters rows by query and author accurately', () => {
    const commits: Record<string, CommitNode> = {
      abc1234: makeCommit('abc1234', ['def5678'], '2026-01-02T10:00:00Z', {
        message: 'fix: resolve SSO auth bug',
        subject: 'fix: resolve SSO auth bug',
        authorName: 'Bob',
        authorLogin: 'bob-dev',
        authorEmail: 'bob@example.com',
      }),
      def5678: makeCommit('def5678', [], '2026-01-01T10:00:00Z', {
        message: 'feat: initial graph engine',
        subject: 'feat: initial graph engine',
        authorName: 'Alice',
        authorLogin: 'alice',
        authorEmail: 'alice@example.com',
      }),
    };
    const layout = computeGraphLayout(
      commits,
      [makeBranch('main', 'abc1234', true)],
      [],
      {
        selectedBranches: [],
        firstParentOnly: false,
        showTags: true,
        defaultBranch: 'main',
      },
    );

    const authors = extractAuthorOptions(layout.rows);
    expect(authors).toHaveLength(2);

    const byQuery = filterGraphRows(layout.rows, { query: 'sso', author: '' });
    expect(byQuery.isFiltered).toBe(true);
    expect(byQuery.rows.map((r) => r.commit.sha)).toEqual(['abc1234']);

    const bySha = filterGraphRows(layout.rows, { query: 'def5', author: '' });
    expect(bySha.rows.map((r) => r.commit.sha)).toEqual(['def5678']);

    const byAuthor = filterGraphRows(layout.rows, { query: '', author: 'alice' });
    expect(byAuthor.rows.map((r) => r.commit.sha)).toEqual(['def5678']);
  });

  it('maintains boundary continuity across multiple parallel branches and octopus merges', () => {
    const commits: Record<string, CommitNode> = {
      tipB: makeCommit('tipB', ['b1'], '2026-01-07T10:00:00Z'),
      octo: makeCommit('octo', ['m2', 'b1', 'c1'], '2026-01-06T10:00:00Z'),
      b1: makeCommit('b1', ['root'], '2026-01-05T10:00:00Z'),
      c1: makeCommit('c1', ['root'], '2026-01-04T10:00:00Z'),
      m2: makeCommit('m2', ['root'], '2026-01-03T10:00:00Z'),
      root: makeCommit('root', [], '2026-01-01T10:00:00Z'),
    };
    const branches = [
      makeBranch('main', 'octo', true),
      makeBranch('feature/b', 'tipB', false),
    ];

    const layout = computeGraphLayout(commits, branches, [], {
      selectedBranches: [],
      firstParentOnly: false,
      showTags: true,
      defaultBranch: 'main',
    });

    expect(layout.rows).toHaveLength(6);
    expect(layout.rows[layout.rows.length - 1]!.commit.sha).toBe('root');

    for (let i = 0; i < layout.rows.length - 1; i++) {
      const uniqueBottom = Array.from(
        new Set(layout.rows[i]!.bottomSegments.map((s) => `${s.toLane}:${s.colorIndex}`)),
      ).sort();
      const uniqueNextTop = Array.from(
        new Set(layout.rows[i + 1]!.topSegments.map((s) => `${s.fromLane}:${s.colorIndex}`)),
      ).sort();
      expect(uniqueNextTop).toEqual(uniqueBottom);
    }
  });
});
