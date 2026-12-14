import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type {
  NetworkAST,
  NetworkEdge,
  NetworkNode,
  NetworkNodeShape,
} from '@shared/types';
import type { DiagramTheme } from '../themes/themes';
import { estimateTextWidth, estimateWrappedLines } from './layout';
import { DEFAULT_NEW_NETWORK_NODE_SHAPE } from '@shared/mermaid/networkOps';

export interface NetworkRFNodeData extends Record<string, unknown> {
  node: NetworkNode;
  theme: DiagramTheme;
  isSearchMatch: boolean;
  isHub: boolean;
  /** Show the whole label instead of clamping it to two lines */
  fullText: boolean;
  /** Width the label wraps at when `fullText` is on, so the wrapped block fits inside the shape */
  textBoxW?: number;
}

export interface NetworkRFEdgeData extends Record<string, unknown> {
  edge: NetworkEdge;
  theme: DiagramTheme;
  /** Non-zero curvature offset when multiple edges connect the same node pair */
  curveOffset: number;
  hasEndArrow: boolean;
  hasStartArrow: boolean;
}

const SIZE_METRICS: Record<
  NetworkNode['size'],
  { minCircle: number; maxCircle: number; fontSize: number; ovalH: number }
> = {
  sm: { minCircle: 58, maxCircle: 74, fontSize: 11.5, ovalH: 46 },
  md: { minCircle: 82, maxCircle: 102, fontSize: 13, ovalH: 56 },
  lg: { minCircle: 112, maxCircle: 136, fontSize: 14.5, ovalH: 70 },
};

/** Tailwind `leading-snug` */
const LINE_HEIGHT_RATIO = 1.375;

export interface NetworkNodeDims {
  w: number;
  h: number;
  /** Label wrap width; only set when measuring for full-text display */
  textBoxW?: number;
}

/**
 * Measure crisp dimensions for a Network Graph node.
 * Short labels stay clean circles; longer labels gracefully expand into balanced ovals
 * so text never overflows or clips. With `fullText`, labels that would otherwise be
 * clamped to two lines grow the node until every line fits inside the shape.
 */
export function measureNetworkNode(node: NetworkNode, fullText = false): NetworkNodeDims {
  const m = SIZE_METRICS[node.size ?? 'md'] ?? SIZE_METRICS.md;
  const textW = estimateTextWidth(node.label || node.id, m.fontSize);
  const lineH = Math.ceil(m.fontSize * LINE_HEIGHT_RATIO);

  if (node.shape === 'oval') {
    const w = Math.min(220, Math.max(m.minCircle + 22, Math.ceil(textW + 40)));
    if (!fullText) return { w, h: m.ovalH };
    if (textW + 40 <= 220) return { w, h: m.ovalH, textBoxW: w - 30 };
    // A roughly 2:1 ellipse whose inscribed rectangle holds the wrapped text block
    return measureEllipseAround(textW, lineH, 2, { w: m.minCircle + 22, h: m.ovalH });
  }

  if (node.shape === 'rounded' || node.shape === 'rect') {
    const w = Math.min(230, Math.max(m.minCircle + 28, Math.ceil(textW + 38)));
    const h = Math.max(44, m.ovalH - 6);
    if (!fullText) return { w, h };
    const textBoxW = w - 38;
    const lines = estimateWrappedLines(textW, textBoxW);
    return { w, h: Math.max(h, lines * lineH + 22), textBoxW };
  }

  // Default 'circle': true circle when text fits comfortably in 1-2 lines, gentle ellipse if very long
  const maxSingleLineInCircle = m.maxCircle - 22;
  if (textW <= maxSingleLineInCircle * 1.45) {
    const needed = textW <= maxSingleLineInCircle ? textW + 26 : Math.ceil(textW * 0.62 + 28);
    const d = Math.max(m.minCircle, Math.min(m.maxCircle, Math.round(needed)));
    return fullText ? { w: d, h: d, textBoxW: d - 24 } : { w: d, h: d };
  }

  if (fullText) {
    const ellipse = measureEllipseAround(textW, lineH, 1, { w: m.maxCircle, h: m.maxCircle });
    const d = Math.max(ellipse.w, ellipse.h);
    return { w: d, h: d, textBoxW: ellipse.textBoxW };
  }

  const w = Math.min(210, Math.max(m.maxCircle, Math.ceil(textW * 0.78 + 34)));
  const h = Math.max(m.minCircle, Math.round(Math.min(m.maxCircle, w * 0.68)));
  return { w, h };
}

/**
 * Size an ellipse with roughly the given width:height `aspect` so that a block of
 * wrapped text fits inside its inscribed rectangle (w/√2 × h/√2).
 */
function measureEllipseAround(
  textW: number,
  lineH: number,
  aspect: number,
  min: { w: number; h: number },
): Required<NetworkNodeDims> {
  const area = textW * lineH * 1.12;
  const textBoxW = Math.round(Math.min(260, Math.max(96, Math.sqrt(area * aspect))));
  const textBoxH = estimateWrappedLines(textW, textBoxW) * lineH;
  return {
    w: Math.max(min.w, Math.ceil(textBoxW * Math.SQRT2 + 16)),
    h: Math.max(min.h, Math.ceil(textBoxH * Math.SQRT2 + 14)),
    textBoxW,
  };
}

/** Dimensions of a node created with the default shape and size, for placing it before it exists. */
export function measureNewNetworkNode(label: string, fullText = false): NetworkNodeDims {
  return measureNetworkNode(
    { id: '', label, shape: DEFAULT_NEW_NETWORK_NODE_SHAPE, size: 'md' },
    fullText,
  );
}

/**
 * Compute exact 360-degree boundary intersection point from a node's center toward a target point.
 */
export function getNetworkPerimeterPoint(
  center: { x: number; y: number },
  size: { w: number; h: number },
  shape: NetworkNodeShape,
  toward: { x: number; y: number },
  padding = 1.5,
): { x: number; y: number } {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) {
    return { x: center.x, y: center.y };
  }

  const rx = Math.max(4, size.w / 2 + padding);
  const ry = Math.max(4, size.h / 2 + padding);

  if (shape === 'circle' || shape === 'oval') {
    // Exact ellipse perimeter intersection: (t*dx/rx)^2 + (t*dy/ry)^2 = 1
    const denom = Math.hypot(dx / rx, dy / ry);
    const t = denom > 0 ? 1 / denom : 0;
    return {
      x: center.x + dx * t,
      y: center.y + dy * t,
    };
  }

  // Ray-box intersection for 'rect' and 'rounded'
  const tx = Math.abs(dx) > 0.0001 ? rx / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.0001 ? ry / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return {
    x: center.x + dx * t,
    y: center.y + dy * t,
  };
}

/**
 * Deterministic organic force-directed layout.
 * - Preserves `manualPosition` for pinned nodes (unless `ignoreManual` is true).
 * - Untangles cyclic graphs, multi-parent convergence, and cross-links cleanly.
 */
export function computeNetworkPositions(
  ast: NetworkAST,
  ignoreManual = false,
  fullText = false,
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>();
  const n = ast.nodes.length;
  if (n === 0) return result;

  const dims = new Map<string, { w: number; h: number }>();
  for (const node of ast.nodes) {
    dims.set(node.id, measureNetworkNode(node, fullText));
  }

  // Build adjacency and degree map
  const adj = new Map<string, Set<string>>();
  for (const node of ast.nodes) adj.set(node.id, new Set());
  for (const edge of ast.edges) {
    if (adj.has(edge.source) && adj.has(edge.target) && edge.source !== edge.target) {
      adj.get(edge.source)!.add(edge.target);
      adj.get(edge.target)!.add(edge.source);
    }
  }

  const pinnedIds = new Set<string>();
  const centers = new Map<string, { x: number; y: number }>();

  if (!ignoreManual) {
    for (const node of ast.nodes) {
      if (node.manualPosition) {
        const d = dims.get(node.id)!;
        pinnedIds.add(node.id);
        centers.set(node.id, {
          x: node.manualPosition.x + d.w / 2,
          y: node.manualPosition.y + d.h / 2,
        });
      }
    }
  }

  // If every single node already has a manual position, return directly
  if (pinnedIds.size === n) {
    for (const node of ast.nodes) {
      result.set(node.id, { ...node.manualPosition! });
    }
    return result;
  }

  // Initialize unpinned nodes deterministically
  const unpinnedNodes = ast.nodes.filter((node) => !pinnedIds.has(node.id));

  if (pinnedIds.size === 0) {
    // Full organic layout: seed via BFS rings starting from highest-degree hub node
    const sortedByDegree = [...ast.nodes].sort((a, b) => {
      const degDiff = (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0);
      if (degDiff !== 0) return degDiff;
      const sizeWeight = (s: NetworkNode['size']) => (s === 'lg' ? 2 : s === 'md' ? 1 : 0);
      return sizeWeight(b.size) - sizeWeight(a.size);
    });

    const visited = new Set<string>();
    const rings: string[][] = [];

    for (const seed of sortedByDegree) {
      if (visited.has(seed.id)) continue;
      const queue: Array<{ id: string; depth: number }> = [{ id: seed.id, depth: 0 }];
      visited.add(seed.id);
      const baseDepth = rings.length;
      while (queue.length > 0) {
        const cur = queue.shift()!;
        const ringIdx = baseDepth + cur.depth;
        if (!rings[ringIdx]) rings[ringIdx] = [];
        rings[ringIdx].push(cur.id);
        for (const nb of adj.get(cur.id) ?? []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push({ id: nb, depth: cur.depth + 1 });
          }
        }
      }
    }

    rings.forEach((ring, rIdx) => {
      if (rIdx === 0 && ring.length === 1) {
        centers.set(ring[0], { x: 0, y: 0 });
        return;
      }
      const radius = Math.max(150, rIdx * 175);
      ring.forEach((id, i) => {
        const angle = (2 * Math.PI * i) / ring.length - Math.PI / 2 + rIdx * 0.35;
        centers.set(id, {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius,
        });
      });
    });
  } else {
    // Partial pinning: place each new unpinned node near centroid of its connected pinned neighbors
    const pinnedList = Array.from(centers.values());
    const avgAllX = pinnedList.reduce((acc, p) => acc + p.x, 0) / pinnedList.length;
    const avgAllY = pinnedList.reduce((acc, p) => acc + p.y, 0) / pinnedList.length;

    unpinnedNodes.forEach((node, idx) => {
      const pinnedNeighbors = Array.from(adj.get(node.id) ?? [])
        .map((id) => centers.get(id))
        .filter((p): p is { x: number; y: number } => Boolean(p));

      const base =
        pinnedNeighbors.length > 0
          ? {
              x: pinnedNeighbors.reduce((a, p) => a + p.x, 0) / pinnedNeighbors.length,
              y: pinnedNeighbors.reduce((a, p) => a + p.y, 0) / pinnedNeighbors.length,
            }
          : { x: avgAllX, y: avgAllY };

      const angle = (idx * 2.399963) + 0.6; // golden angle spread
      centers.set(node.id, {
        x: base.x + Math.cos(angle) * 165,
        y: base.y + Math.sin(angle) * 165,
      });
    });
  }

  // Deterministic Fruchterman-Reingold / spring relaxation
  const iterations = pinnedIds.size === 0 ? 150 : 75;
  const baseIdealDist = 175;
  const repulsionConst = 38000;

  for (let iter = 0; iter < iterations; iter++) {
    const temp = Math.max(1.5, 42 * (1 - iter / iterations));
    const disp = new Map<string, { dx: number; dy: number }>();
    for (const node of ast.nodes) disp.set(node.id, { dx: 0, dy: 0 });

    // Pairwise repulsion (accounts for node sizes so circles never overlap)
    for (let i = 0; i < n; i++) {
      const u = ast.nodes[i];
      const pu = centers.get(u.id)!;
      const du = dims.get(u.id)!;
      const ru = Math.max(du.w, du.h) / 2;

      for (let j = i + 1; j < n; j++) {
        const v = ast.nodes[j];
        const pv = centers.get(v.id)!;
        const dv = dims.get(v.id)!;
        const rv = Math.max(dv.w, dv.h) / 2;

        let dx = pu.x - pv.x;
        let dy = pu.y - pv.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.1) {
          // Deterministic tie-breaker
          const angle = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          dist = 1;
        }

        const minSep = ru + rv + 56;
        let force = repulsionConst / (dist * dist);
        if (dist < minSep) {
          force += (minSep - dist) * 1.4;
        }
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        disp.get(u.id)!.dx += fx;
        disp.get(u.id)!.dy += fy;
        disp.get(v.id)!.dx -= fx;
        disp.get(v.id)!.dy -= fy;
      }
    }

    // Spring attraction along edges
    for (const edge of ast.edges) {
      if (edge.source === edge.target) continue;
      const pu = centers.get(edge.source);
      const pv = centers.get(edge.target);
      if (!pu || !pv) continue;

      const du = dims.get(edge.source)!;
      const dv = dims.get(edge.target)!;
      const ru = Math.max(du.w, du.h) / 2;
      const rv = Math.max(dv.w, dv.h) / 2;
      const ideal = baseIdealDist + (ru + rv) * 0.55 + (edge.label ? 36 : 0);

      const dx = pv.x - pu.x;
      const dy = pv.y - pu.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const force = (dist - ideal) * 0.14;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      disp.get(edge.source)!.dx += fx;
      disp.get(edge.source)!.dy += fy;
      disp.get(edge.target)!.dx -= fx;
      disp.get(edge.target)!.dy -= fy;
    }

    // Gentle centering gravity for unpinned graphs
    if (pinnedIds.size === 0) {
      for (const node of ast.nodes) {
        const p = centers.get(node.id)!;
        disp.get(node.id)!.dx -= p.x * 0.015;
        disp.get(node.id)!.dy -= p.y * 0.015;
      }
    }

    // Apply clamped displacements only to unpinned nodes
    for (const node of ast.nodes) {
      if (pinnedIds.has(node.id)) continue;
      const p = centers.get(node.id)!;
      const d = disp.get(node.id)!;
      const mag = Math.hypot(d.dx, d.dy);
      if (mag > 0.001) {
        const step = Math.min(mag, temp);
        p.x += (d.dx / mag) * step;
        p.y += (d.dy / mag) * step;
      }
    }
  }

  // Convert center coords back to top-left coords and shift into clean positive canvas coordinates when fully auto
  let minX = Infinity;
  let minY = Infinity;
  if (pinnedIds.size === 0) {
    for (const node of ast.nodes) {
      const c = centers.get(node.id)!;
      const d = dims.get(node.id)!;
      minX = Math.min(minX, c.x - d.w / 2);
      minY = Math.min(minY, c.y - d.h / 2);
    }
  } else {
    minX = 0;
    minY = 0;
  }

  const shiftX = pinnedIds.size === 0 ? 60 - minX : 0;
  const shiftY = pinnedIds.size === 0 ? 60 - minY : 0;

  for (const node of ast.nodes) {
    if (pinnedIds.has(node.id) && node.manualPosition) {
      result.set(node.id, { ...node.manualPosition });
    } else {
      const c = centers.get(node.id)!;
      const d = dims.get(node.id)!;
      result.set(node.id, {
        x: Math.round(c.x - d.w / 2 + shiftX),
        y: Math.round(c.y - d.h / 2 + shiftY),
      });
    }
  }

  return result;
}

/**
 * Pick an uncluttered nearby top-left position for a newly added node connected to `anchorNode`.
 */
export function pickOpenPositionNear(
  ast: NetworkAST,
  anchorId: string,
  renderedPositions: Map<string, { x: number; y: number }>,
  newNodeDims: { w: number; h: number } = measureNewNetworkNode('New Idea'),
  fullText = false,
): { x: number; y: number } {
  const anchorPos = renderedPositions.get(anchorId);
  const anchorNode = ast.nodes.find((n) => n.id === anchorId);
  if (!anchorPos || !anchorNode) {
    return { x: 180 + ast.nodes.length * 40, y: 180 };
  }
  const anchorDim = measureNetworkNode(anchorNode, fullText);
  const ax = anchorPos.x + anchorDim.w / 2;
  const ay = anchorPos.y + anchorDim.h / 2;

  const existingCenters = ast.nodes
    .map((n) => {
      const p = renderedPositions.get(n.id);
      if (!p) return null;
      const d = measureNetworkNode(n, fullText);
      return { x: p.x + d.w / 2, y: p.y + d.h / 2 };
    })
    .filter((p): p is { x: number; y: number } => Boolean(p));

  const dist = Math.max(anchorDim.w, anchorDim.h) / 2 + Math.max(newNodeDims.w, newNodeDims.h) / 2 + 110;
  let best = { x: ax + dist, y: ay + 60 };
  let bestClearance = -1;

  // Test 12 radial candidates starting from lower-right / lower-left (feels organic)
  const anglesDeg = [55, 125, 0, 180, 30, 150, 90, -35, -145, -90, 15, 165];
  for (const deg of anglesDeg) {
    const rad = (deg * Math.PI) / 180;
    const cx = ax + Math.cos(rad) * dist;
    const cy = ay + Math.sin(rad) * dist;
    let minD = Infinity;
    for (const other of existingCenters) {
      minD = Math.min(minD, Math.hypot(cx - other.x, cy - other.y));
    }
    if (minD > bestClearance) {
      bestClearance = minD;
      best = { x: cx, y: cy };
    }
  }

  return {
    x: Math.round(best.x - newNodeDims.w / 2),
    y: Math.round(best.y - newNodeDims.h / 2),
  };
}

/**
 * Convert a NetworkAST into React Flow nodes and 360-degree floating edges.
 */
export function layoutNetwork(
  ast: NetworkAST,
  theme: DiagramTheme,
  searchQuery: string,
  fullText = false,
): {
  nodes: Node<NetworkRFNodeData>[];
  edges: Edge<NetworkRFEdgeData>[];
  positions: Map<string, { x: number; y: number }>;
} {
  const positions = computeNetworkPositions(ast, false, fullText);
  const q = searchQuery.trim().toLowerCase();

  // Compute degrees to visually emphasize hub nodes gently
  const degrees = new Map<string, number>();
  for (const e of ast.edges) {
    degrees.set(e.source, (degrees.get(e.source) ?? 0) + 1);
    degrees.set(e.target, (degrees.get(e.target) ?? 0) + 1);
  }

  const rfNodes: Node<NetworkRFNodeData>[] = ast.nodes.map((node) => {
    const d = measureNetworkNode(node, fullText);
    const pos = positions.get(node.id) ?? { x: 100, y: 100 };
    const isHub = node.size === 'lg' || (degrees.get(node.id) ?? 0) >= 4;

    return {
      id: node.id,
      type: 'networkNode',
      position: pos,
      width: d.w,
      height: d.h,
      zIndex: 10,
      data: {
        node,
        theme,
        isSearchMatch: Boolean(q && node.label.toLowerCase().includes(q)),
        isHub,
        fullText,
        textBoxW: d.textBoxW,
      },
    };
  });

  // Group parallel edges between the same unordered pair so they curve slightly apart
  const pairGroups = new Map<string, string[]>();
  for (const edge of ast.edges) {
    const key = edge.source < edge.target ? `${edge.source}::${edge.target}` : `${edge.target}::${edge.source}`;
    const list = pairGroups.get(key) ?? [];
    list.push(edge.id);
    pairGroups.set(key, list);
  }

  const rfEdges: Edge<NetworkRFEdgeData>[] = ast.edges.map((edge) => {
    const stroke = edge.color ?? theme.flowEdgeColor;
    const isDotted = edge.edgeStyle === 'dotted-line' || edge.edgeStyle === 'dotted-arrow';
    const isThick = edge.edgeStyle === 'thick-line' || edge.edgeStyle === 'thick-arrow';
    const hasEndArrow =
      edge.edgeStyle === 'arrow' ||
      edge.edgeStyle === 'dotted-arrow' ||
      edge.edgeStyle === 'thick-arrow' ||
      edge.edgeStyle === 'bi-arrow';
    const hasStartArrow = edge.edgeStyle === 'bi-arrow';

    const pairKey =
      edge.source < edge.target ? `${edge.source}::${edge.target}` : `${edge.target}::${edge.source}`;
    const siblings = pairGroups.get(pairKey) ?? [edge.id];
    const siblingIdx = siblings.indexOf(edge.id);
    let curveOffset = 0;
    if (siblings.length > 1) {
      const centered = siblingIdx - (siblings.length - 1) / 2;
      const dirSign = edge.source < edge.target ? 1 : -1;
      curveOffset = centered * 46 * dirSign;
    }

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'floatingEdge',
      label: edge.label,
      style: {
        stroke,
        strokeWidth: isThick ? 3.4 : 2.1,
        strokeDasharray: isDotted ? '6 5' : undefined,
      },
      markerEnd: hasEndArrow
        ? { type: MarkerType.ArrowClosed, color: stroke, width: 17, height: 17 }
        : undefined,
      markerStart: hasStartArrow
        ? { type: MarkerType.ArrowClosed, color: stroke, width: 17, height: 17 }
        : undefined,
      data: {
        edge,
        theme,
        curveOffset,
        hasEndArrow,
        hasStartArrow,
      },
    };
  });

  return { nodes: rfNodes, edges: rfEdges, positions };
}
