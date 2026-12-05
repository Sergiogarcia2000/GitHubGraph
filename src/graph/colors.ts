// High-contrast lane colors designed to look crisp on both GitHub Light and Dark themes
export const GRAPH_PALETTE = [
  '#2f81f7', // 0: GitHub Blue (reserved primarily for default branch)
  '#3fb950', // 1: Green
  '#a371f7', // 2: Purple
  '#f0883e', // 3: Orange
  '#db61a2', // 4: Pink
  '#2da44e', // 5: Emerald
  '#39c5cf', // 6: Cyan
  '#d29922', // 7: Amber
  '#f85149', // 8: Coral Red
  '#79c0ff', // 9: Sky Blue
] as const;

export function getLaneColor(colorIndex: number): string {
  const safe = ((colorIndex % GRAPH_PALETTE.length) + GRAPH_PALETTE.length) % GRAPH_PALETTE.length;
  return GRAPH_PALETTE[safe] ?? GRAPH_PALETTE[0];
}
