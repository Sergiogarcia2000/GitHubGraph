import type { BranchRef, CommitNode, TagRef } from '@/types/git';
import { GRAPH_PALETTE } from './colors';

export interface GraphSegment {
  fromLane: number;
  toLane: number;
  colorIndex: number;
}

export interface GraphRow {
  commit: CommitNode;
  lane: number;
  colorIndex: number;
  isMerge: boolean;
  isHeadTip: boolean;
  branches: BranchRef[];
  tags: TagRef[];
  topSegments: GraphSegment[];
  bottomSegments: GraphSegment[];
  hasUnloadedParent: boolean;
}

export interface GraphLayoutResult {
  rows: GraphRow[];
  maxLanes: number;
}

export interface LayoutOptions {
  selectedBranches: string[];
  firstParentOnly: boolean;
  showTags: boolean;
  defaultBranch: string;
}

interface LaneSlot {
  expectedSha: string;
  colorIndex: number;
}

function getCommitTimestamp(commit: CommitNode): number {
  const t = Date.parse(commit.committedDate || commit.authoredDate || '');
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Selects which commits participate in the graph given selected branches & first-parent mode.
 */
export function selectVisibleCommits(
  commits: Record<string, CommitNode>,
  branches: BranchRef[],
  selectedBranches: string[],
  firstParentOnly: boolean,
): { visibleCommits: CommitNode[]; effectiveParents: Map<string, string[]> } {
  const effectiveParents = new Map<string, string[]>();

  const activeBranches =
    selectedBranches.length > 0
      ? branches.filter((b) => selectedBranches.includes(b.name))
      : branches.filter((b) => b.isLoaded);

  const selectedShas = new Set<string>();

  if (firstParentOnly) {
    // Walk strictly along parents[0] from each active branch tip
    const seeds =
      activeBranches.length > 0
        ? activeBranches.map((b) => b.sha)
        : Object.keys(commits);

    for (const startSha of seeds) {
      let currentSha: string | undefined = startSha;
      const visitedLocal = new Set<string>();
      while (currentSha && !visitedLocal.has(currentSha)) {
        const commitNode: CommitNode | undefined = commits[currentSha];
        if (!commitNode) break;
        visitedLocal.add(currentSha);
        selectedShas.add(currentSha);
        currentSha = commitNode.parents[0];
      }
    }
  } else if (selectedBranches.length > 0) {
    // Walk full ancestry from the selected branch tips
    const queue: string[] = activeBranches.map((b) => b.sha);
    while (queue.length > 0) {
      const sha = queue.pop()!;
      if (selectedShas.has(sha) || !commits[sha]) continue;
      selectedShas.add(sha);
      for (const p of commits[sha].parents) {
        if (commits[p] && !selectedShas.has(p)) {
          queue.push(p);
        }
      }
    }
  } else {
    for (const sha of Object.keys(commits)) {
      selectedShas.add(sha);
    }
  }

  const visibleCommits: CommitNode[] = [];
  for (const sha of selectedShas) {
    const commit = commits[sha];
    if (!commit) continue;
    visibleCommits.push(commit);

    const rawParents = firstParentOnly
      ? commit.parents.slice(0, 1)
      : commit.parents;
    effectiveParents.set(
      sha,
      rawParents.filter((p) => selectedShas.has(p)),
    );
  }

  return { visibleCommits, effectiveParents };
}

/**
 * Topological sort that always places children strictly above their parents,
 * breaking ties by committedDate descending (and default branch tip priority).
 */
export function topoSortCommits(
  visibleCommits: CommitNode[],
  effectiveParents: Map<string, string[]>,
  defaultBranchTipSha?: string,
): CommitNode[] {
  const bySha = new Map<string, CommitNode>();
  const inDegree = new Map<string, number>();

  for (const c of visibleCommits) {
    bySha.set(c.sha, c);
    inDegree.set(c.sha, 0);
  }

  for (const c of visibleCommits) {
    const parents = effectiveParents.get(c.sha) ?? [];
    for (const p of parents) {
      if (inDegree.has(p)) {
        inDegree.set(p, (inDegree.get(p) ?? 0) + 1);
      }
    }
  }

  const ready: CommitNode[] = [];
  for (const c of visibleCommits) {
    if ((inDegree.get(c.sha) ?? 0) === 0) {
      ready.push(c);
    }
  }

  const compareReady = (a: CommitNode, b: CommitNode): number => {
    const ta = getCommitTimestamp(a);
    const tb = getCommitTimestamp(b);
    if (ta !== tb) return tb - ta; // newest first
    if (defaultBranchTipSha) {
      if (a.sha === defaultBranchTipSha && b.sha !== defaultBranchTipSha) return -1;
      if (b.sha === defaultBranchTipSha && a.sha !== defaultBranchTipSha) return 1;
    }
    return a.sha.localeCompare(b.sha);
  };

  const ordered: CommitNode[] = [];
  const emitted = new Set<string>();

  while (ready.length > 0) {
    // Pick highest priority ready commit
    let bestIdx = 0;
    for (let i = 1; i < ready.length; i++) {
      if (compareReady(ready[i]!, ready[bestIdx]!) < 0) {
        bestIdx = i;
      }
    }
    const [current] = ready.splice(bestIdx, 1);
    if (!current || emitted.has(current.sha)) continue;
    emitted.add(current.sha);
    ordered.push(current);

    const parents = effectiveParents.get(current.sha) ?? [];
    for (const p of parents) {
      if (!inDegree.has(p)) continue;
      const nextDeg = (inDegree.get(p) ?? 1) - 1;
      inDegree.set(p, nextDeg);
      if (nextDeg === 0) {
        const parentNode = bySha.get(p);
        if (parentNode && !emitted.has(p)) {
          ready.push(parentNode);
        }
      }
    }
  }

  // Defensive fallback if any commits were not emitted (e.g. malformed cyclic data)
  if (ordered.length < visibleCommits.length) {
    const remaining = visibleCommits
      .filter((c) => !emitted.has(c.sha))
      .sort(compareReady);
    ordered.push(...remaining);
  }

  return ordered;
}

/**
 * Computes full row-by-row SVG lane layout for the vertical commit graph.
 */
export function computeGraphLayout(
  commits: Record<string, CommitNode>,
  branches: BranchRef[],
  tags: TagRef[],
  options: LayoutOptions,
): GraphLayoutResult {
  const { visibleCommits, effectiveParents } = selectVisibleCommits(
    commits,
    branches,
    options.selectedBranches,
    options.firstParentOnly,
  );

  const defaultBranchRef = branches.find(
    (b) => b.isDefault || b.name === options.defaultBranch,
  );

  const ordered = topoSortCommits(
    visibleCommits,
    effectiveParents,
    defaultBranchRef?.sha,
  );

  // Index branch & tag badges by commit SHA
  const branchesBySha = new Map<string, BranchRef[]>();
  const activeBranchSet =
    options.selectedBranches.length > 0
      ? new Set(options.selectedBranches)
      : null;

  for (const b of branches) {
    if (activeBranchSet && !activeBranchSet.has(b.name)) continue;
    const list = branchesBySha.get(b.sha) ?? [];
    list.push(b);
    branchesBySha.set(b.sha, list);
  }
  // Ensure default branch badge appears first on its commit
  for (const list of branchesBySha.values()) {
    list.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  const tagsBySha = new Map<string, TagRef[]>();
  if (options.showTags) {
    for (const t of tags) {
      const list = tagsBySha.get(t.sha) ?? [];
      list.push(t);
      tagsBySha.set(t.sha, list);
    }
  }

  let lanes: Array<LaneSlot | null> = [];
  let nextColorCounter = 1; // Reserve color 0 for default branch trunk
  let defaultBranchColorClaimed = false;

  const allocColor = (isDefaultTrunk: boolean): number => {
    if (isDefaultTrunk && !defaultBranchColorClaimed) {
      defaultBranchColorClaimed = true;
      return 0;
    }
    const nonZeroCount = GRAPH_PALETTE.length - 1;
    const color = 1 + ((nextColorCounter - 1) % nonZeroCount);
    nextColorCounter += 1;
    return color;
  };

  const findEmptyLane = (arr: Array<LaneSlot | null>, preferZero: boolean): number => {
    if (preferZero && (arr.length === 0 || arr[0] === null)) {
      if (arr.length === 0) arr.push(null);
      return 0;
    }
    const idx = arr.findIndex((slot) => slot === null);
    if (idx !== -1) return idx;
    arr.push(null);
    return arr.length - 1;
  };

  const rows: GraphRow[] = [];
  let maxLanes = 1;

  for (const commit of ordered) {
    const commitBranches = branchesBySha.get(commit.sha) ?? [];
    const commitTags = tagsBySha.get(commit.sha) ?? [];
    const isDefaultTip = commitBranches.some(
      (b) => b.isDefault || b.name === options.defaultBranch,
    );

    const topSegments: GraphSegment[] = [];
    const bottomSegments: GraphSegment[] = [];

    // 1. Identify incoming lanes expecting this commit
    const matchingIndices: number[] = [];
    for (let k = 0; k < lanes.length; k++) {
      if (lanes[k]?.expectedSha === commit.sha) {
        matchingIndices.push(k);
      }
    }

    let commitLane: number;
    let commitColor: number;
    let isHeadTip = false;

    if (matchingIndices.length === 0) {
      // New tip (no incoming line from above)
      isHeadTip = true;
      commitLane = findEmptyLane(lanes, isDefaultTip);
      commitColor = allocColor(isDefaultTip);
    } else {
      commitLane = matchingIndices[0]!;
      commitColor = lanes[commitLane]!.colorIndex;

      // Primary incoming vertical segment
      topSegments.push({
        fromLane: commitLane,
        toLane: commitLane,
        colorIndex: commitColor,
      });

      // Converging incoming branches (branch-point where multiple children share this parent)
      for (let m = 1; m < matchingIndices.length; m++) {
        const extraLane = matchingIndices[m]!;
        const extraSlot = lanes[extraLane]!;
        topSegments.push({
          fromLane: extraLane,
          toLane: commitLane,
          colorIndex: extraSlot.colorIndex,
        });
      }
    }

    // 2. Passing lanes (lanes NOT expecting this commit) go from top -> center straight
    const nextLanes: Array<LaneSlot | null> = lanes.map((slot, idx) => {
      if (!slot) return null;
      if (matchingIndices.includes(idx)) return null;
      topSegments.push({
        fromLane: idx,
        toLane: idx,
        colorIndex: slot.colorIndex,
      });
      return { ...slot };
    });

    while (nextLanes.length <= commitLane) {
      nextLanes.push(null);
    }

    // 3. Assign outgoing edges for this commit's visible parents
    const parents = effectiveParents.get(commit.sha) ?? [];
    const isMerge = commit.parents.length > 1;
    const hasUnloadedParent =
      commit.parents.length > 0 &&
      (options.firstParentOnly
        ? parents.length === 0
        : parents.length < commit.parents.length);

    if (parents.length > 0) {
      // First parent continues straight down in commitLane so branch lines
      // converge directly into the fork-point commit node rather than prematurely.
      const firstParent = parents[0]!;
      nextLanes[commitLane] = {
        expectedSha: firstParent,
        colorIndex: commitColor,
      };
      bottomSegments.push({
        fromLane: commitLane,
        toLane: commitLane,
        colorIndex: commitColor,
      });

      // Additional merge parents (parents[1..n])
      for (let pIdx = 1; pIdx < parents.length; pIdx++) {
        const mergeParent = parents[pIdx]!;
        const existingIdx = nextLanes.findIndex(
          (s) => s?.expectedSha === mergeParent,
        );

        if (existingIdx !== -1) {
          bottomSegments.push({
            fromLane: commitLane,
            toLane: existingIdx,
            colorIndex: nextLanes[existingIdx]!.colorIndex,
          });
        } else {
          const targetLane = findEmptyLane(nextLanes, false);
          const mergeColor = allocColor(false);
          nextLanes[targetLane] = {
            expectedSha: mergeParent,
            colorIndex: mergeColor,
          };
          bottomSegments.push({
            fromLane: commitLane,
            toLane: targetLane,
            colorIndex: mergeColor,
          });
        }
      }
    }

    // 4. Emit bottom half for all passing lanes
    for (let k = 0; k < lanes.length; k++) {
      const slot = lanes[k];
      if (!slot) continue;
      if (matchingIndices.includes(k)) continue;
      bottomSegments.push({
        fromLane: k,
        toLane: k,
        colorIndex: slot.colorIndex,
      });
    }

    // Trim trailing null slots for clean width calculation
    while (nextLanes.length > 0 && nextLanes[nextLanes.length - 1] === null) {
      nextLanes.pop();
    }

    const rowLaneSpan = Math.max(
      commitLane + 1,
      lanes.length,
      nextLanes.length,
      ...topSegments.map((s) => Math.max(s.fromLane, s.toLane) + 1),
      ...bottomSegments.map((s) => Math.max(s.fromLane, s.toLane) + 1),
    );
    if (rowLaneSpan > maxLanes) {
      maxLanes = rowLaneSpan;
    }

    rows.push({
      commit,
      lane: commitLane,
      colorIndex: commitColor,
      isMerge,
      isHeadTip,
      branches: commitBranches,
      tags: commitTags,
      topSegments,
      bottomSegments,
      hasUnloadedParent,
    });

    lanes = nextLanes;
  }

  return {
    rows,
    maxLanes,
  };
}
