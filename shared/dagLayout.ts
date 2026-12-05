import type { CausalEdge, CausalNode } from './schema';

export interface PositionedCausalNode extends CausalNode {
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PositionedCausalEdge extends CausalEdge {
  id: string;
  pathD: string;
  labelX: number;
  labelY: number;
}

export interface CausalGraphLayout {
  width: number;
  height: number;
  nodes: PositionedCausalNode[];
  edges: PositionedCausalEdge[];
}

const CATEGORY_ORDER: Record<CausalNode['category'], number> = {
  trigger: 0,
  mechanism: 1,
  bottleneck: 2,
  outcome: 3,
};

/**
 * Deterministic Sugiyama-lite layered DAG layout so the LLM NEVER outputs raw pixel x,y!
 * Guarantees crisp spacing, zero overlapping cards, and smooth cubic Bezier flow splines.
 */
export function computeCausalLayout(
  rawNodes: CausalNode[],
  rawEdges: CausalEdge[]
): CausalGraphLayout {
  const nodes = rawNodes.slice(0, 8);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const validEdges = rawEdges.filter((e) => nodeMap.has(e.from) && nodeMap.has(e.to) && e.from !== e.to);

  // Assign topological layer (rank) using longest-path + category hint
  const ranks = new Map<string, number>();
  for (const n of nodes) {
    ranks.set(n.id, CATEGORY_ORDER[n.category] ?? 0);
  }

  for (let iter = 0; iter < nodes.length; iter++) {
    for (const e of validEdges) {
      const fromRank = ranks.get(e.from) ?? 0;
      const toRank = ranks.get(e.to) ?? 0;
      if (toRank <= fromRank) {
        ranks.set(e.to, Math.min(4, fromRank + 1));
      }
    }
  }

  // Compress ranks to contiguous 0..K columns
  const distinctRanks = Array.from(new Set(ranks.values())).sort((a, b) => a - b);
  const rankRemap = new Map(distinctRanks.map((r, idx) => [r, idx]));

  const columns: CausalNode[][] = distinctRanks.map(() => []);
  for (const n of nodes) {
    const col = rankRemap.get(ranks.get(n.id) ?? 0) ?? 0;
    columns[col].push(n);
  }

  const NODE_W = 216;
  const NODE_H = 92;
  const COL_GAP = 68;
  const ROW_GAP = 26;
  const PAD_X = 24;
  const PAD_Y = 26;

  const numCols = Math.max(1, columns.length);
  const maxRows = Math.max(1, ...columns.map((c) => c.length));

  const totalWidth = PAD_X * 2 + numCols * NODE_W + (numCols - 1) * COL_GAP;
  const totalHeight = Math.max(172, PAD_Y * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP);

  const positionedNodes: PositionedCausalNode[] = [];
  const posById = new Map<string, PositionedCausalNode>();

  columns.forEach((colNodes, colIdx) => {
    const colHeight = colNodes.length * NODE_H + Math.max(0, colNodes.length - 1) * ROW_GAP;
    const startY = (totalHeight - colHeight) / 2;
    const x = PAD_X + colIdx * (NODE_W + COL_GAP);

    colNodes.forEach((node, rowIdx) => {
      const y = startY + rowIdx * (NODE_H + ROW_GAP);
      const pNode: PositionedCausalNode = {
        ...node,
        col: colIdx,
        row: rowIdx,
        x,
        y,
        width: NODE_W,
        height: NODE_H,
      };
      positionedNodes.push(pNode);
      posById.set(node.id, pNode);
    });
  });

  const positionedEdges: PositionedCausalEdge[] = validEdges.map((edge, idx) => {
    const src = posById.get(edge.from)!;
    const dst = posById.get(edge.to)!;

    const x1 = src.x + src.width;
    const y1 = src.y + src.height / 2;
    const x2 = dst.x;
    const y2 = dst.y + dst.height / 2;

    const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
    const pathD =
      x2 >= x1
        ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
        : `M ${src.x + src.width / 2} ${src.y + src.height} C ${src.x + src.width / 2} ${src.y + src.height + 40}, ${dst.x + dst.width / 2} ${dst.y - 40}, ${dst.x + dst.width / 2} ${dst.y}`;

    return {
      ...edge,
      id: `${edge.from}->${edge.to}-${idx}`,
      pathD,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 8,
    };
  });

  return {
    width: totalWidth,
    height: totalHeight,
    nodes: positionedNodes,
    edges: positionedEdges,
  };
}
