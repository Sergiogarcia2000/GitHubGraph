import React from 'react';
import { getLaneColor } from '@/graph/colors';
import type { GraphRow } from '@/graph/layout';

export const ROW_HEIGHT = 38;
export const LANE_WIDTH = 16;
export const GRAPH_PADDING_X = 12;

export function getGraphColumnWidth(maxLanes: number): number {
  const clamped = Math.max(1, Math.min(maxLanes, 18));
  return GRAPH_PADDING_X * 2 + clamped * LANE_WIDTH;
}

interface GraphCellProps {
  row: GraphRow;
  maxLanes: number;
  isFiltered: boolean;
}

function laneX(lane: number): number {
  return GRAPH_PADDING_X + lane * LANE_WIDTH + LANE_WIDTH / 2;
}

export const GraphCell: React.FC<GraphCellProps> = React.memo(
  ({ row, maxLanes, isFiltered }) => {
    const width = getGraphColumnWidth(Math.max(maxLanes, row.lane + 1));
    const midY = ROW_HEIGHT / 2;
    const nodeX = laneX(isFiltered ? 0 : row.lane);
    const nodeColor = getLaneColor(row.colorIndex);

    if (isFiltered) {
      // When text/author filter hides intermediate rows, render clean standalone commit dot
      return (
        <svg
          width={GRAPH_PADDING_X * 2 + LANE_WIDTH}
          height={ROW_HEIGHT}
          viewBox={`0 0 ${GRAPH_PADDING_X * 2 + LANE_WIDTH} ${ROW_HEIGHT}`}
          aria-hidden="true"
          style={{ display: 'block' }}
        >
          <circle
            cx={laneX(0)}
            cy={midY}
            r={row.isMerge ? 5 : 4.2}
            fill={row.isMerge ? 'var(--gbg-bg)' : nodeColor}
            stroke={nodeColor}
            strokeWidth={row.isMerge ? 2.2 : 1.5}
          />
        </svg>
      );
    }

    const hasOutgoingFromCommit = row.bottomSegments.some(
      (s) => s.fromLane === row.lane,
    );

    return (
      <svg
        width={width}
        height={ROW_HEIGHT}
        viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {/* Top half segments (y = 0 -> midY) */}
        {row.topSegments.map((seg, idx) => {
          const x1 = laneX(seg.fromLane);
          const x2 = laneX(seg.toLane);
          const color = getLaneColor(seg.colorIndex);
          if (seg.fromLane === seg.toLane) {
            return (
              <line
                key={`t-${idx}`}
                x1={x1}
                y1={0}
                x2={x2}
                y2={midY}
                stroke={color}
                strokeWidth={2}
                strokeLinecap="butt"
              />
            );
          }
          const cp1Y = midY * 0.62;
          const cp2Y = midY * 0.38;
          return (
            <path
              key={`t-${idx}`}
              d={`M ${x1} 0 C ${x1} ${cp1Y}, ${x2} ${cp2Y}, ${x2} ${midY}`}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeLinecap="round"
            />
          );
        })}

        {/* Bottom half segments (y = midY -> ROW_HEIGHT) */}
        {row.bottomSegments.map((seg, idx) => {
          const x1 = laneX(seg.fromLane);
          const x2 = laneX(seg.toLane);
          const color = getLaneColor(seg.colorIndex);
          if (seg.fromLane === seg.toLane) {
            return (
              <line
                key={`b-${idx}`}
                x1={x1}
                y1={midY}
                x2={x2}
                y2={ROW_HEIGHT}
                stroke={color}
                strokeWidth={2}
                strokeLinecap="butt"
              />
            );
          }
          const half = ROW_HEIGHT - midY;
          const cp1Y = midY + half * 0.62;
          const cp2Y = midY + half * 0.38;
          return (
            <path
              key={`b-${idx}`}
              d={`M ${x1} ${midY} C ${x1} ${cp1Y}, ${x2} ${cp2Y}, ${x2} ${ROW_HEIGHT}`}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeLinecap="round"
            />
          );
        })}

        {/* Subtle dashed stub when commit has unloaded older parents */}
        {row.hasUnloadedParent && !hasOutgoingFromCommit && (
          <line
            x1={nodeX}
            y1={midY + 4}
            x2={nodeX}
            y2={ROW_HEIGHT - 1}
            stroke={nodeColor}
            strokeWidth={2}
            strokeDasharray="2.5 2.5"
            opacity={0.7}
          />
        )}

        {/* Commit node */}
        {row.isMerge ? (
          <>
            <circle
              cx={nodeX}
              cy={midY}
              r={5.2}
              fill="var(--gbg-bg)"
              stroke={nodeColor}
              strokeWidth={2.2}
            />
            <circle cx={nodeX} cy={midY} r={1.8} fill={nodeColor} />
          </>
        ) : (
          <circle
            cx={nodeX}
            cy={midY}
            r={4.3}
            fill={nodeColor}
            stroke="var(--gbg-bg)"
            strokeWidth={1.6}
          />
        )}
      </svg>
    );
  },
);

GraphCell.displayName = 'GraphCell';
