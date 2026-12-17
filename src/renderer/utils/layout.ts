import dagre from '@dagrejs/dagre';
import { MarkerType, Position, type Edge, type Node } from '@xyflow/react';
import type {
  FlowchartAST,
  FlowchartEdge,
  FlowchartNode,
  FlowchartSubgraph,
  MindmapAST,
  MindmapLayoutMode,
  MindmapNode,
} from '@shared/types';
import type { DiagramTheme } from '../themes/themes';

/**
 * Estimate rendered text width accurately for Latin, uppercase, and CJK wide characters.
 */
export function estimateTextWidth(text: string, fontSize = 13): number {
  let units = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) {
      units += 1.05;
    } else if (/[A-Z]/.test(ch)) {
      units += 0.72;
    } else {
      units += 0.6;
    }
  }
  return Math.ceil(units * fontSize);
}

/**
 * Estimate how many visual lines `text` takes inside `boxW`, matching CSS
 * `break-words [overflow-wrap:anywhere]` (wrap at spaces when possible, break long tokens).
 */
export function estimateWrappedLineCount(text: string, fontSize: number, boxW: number): number {
  const trimmed = text.trim();
  if (!trimmed) return 1;
  const safeW = Math.max(24, boxW);
  const spaceW = Math.ceil(0.35 * fontSize);
  const tokens = trimmed.split(/\s+/);
  let lines = 1;
  let lineW = 0;

  for (const tok of tokens) {
    const tokW = estimateTextWidth(tok, fontSize);
    const fits = lineW === 0 ? tokW <= safeW : lineW + spaceW + tokW <= safeW;
    if (fits) {
      lineW = lineW === 0 ? tokW : lineW + spaceW + tokW;
      continue;
    }
    if (lineW > 0) {
      lines += 1;
      lineW = 0;
    }
    if (tokW <= safeW) {
      lineW = tokW;
    } else {
      const effW = tokW * 1.06;
      const chunks = Math.ceil(effW / safeW);
      lines += chunks - 1;
      const rem = effW % safeW;
      lineW = rem === 0 ? safeW : rem;
    }
  }
  return lines;
}

/**
 * Estimated wrapped-line count. Word wrapping breaks lines earlier than a pure
 * glyph-width estimate predicts, so text that wraps gets a little slack.
 */
export function estimateWrappedLines(textW: number, boxW: number): number {
  if (textW <= boxW) return 1;
  return Math.ceil((textW * 1.12) / Math.max(1, boxW));
}

export interface MindmapFlowNodeData extends Record<string, unknown> {
  node: MindmapNode;
  depth: number;
  branchIndex: number;
  side: 'left' | 'right' | 'center' | 'down';
  collapsed: boolean;
  hiddenChildCount: number;
  theme: DiagramTheme;
  isSearchMatch: boolean;
  isDropTarget: boolean;
  /** Show the whole label wrapped across lines instead of truncating to 1 line */
  fullText: boolean;
}

function countDescendants(node: MindmapNode): number {
  let n = 0;
  for (const c of node.children) {
    n += 1 + countDescendants(c);
  }
  return n;
}

export function measureMindmapNode(
  node: MindmapNode,
  depth: number,
  fullText = false,
): { w: number; h: number } {
  const fontSize = depth === 0 ? 15 : depth === 1 ? 13.5 : 13;
  const padX =
    node.shape === 'circle' || node.shape === 'hexagon'
      ? 44
      : node.shape === 'rounded' || node.shape === 'cloud' || node.shape === 'bang'
        ? 38
        : depth === 0
          ? 44
          : 34;
  const minW = depth === 0 ? 136 : 96;
  const maxW = 280;
  const textW = estimateTextWidth(node.label, fontSize);
  const w = Math.min(maxW, Math.max(minW, textW + padX));
  const baseH = depth === 0 ? 48 : 38;
  if (!fullText) return { w, h: baseH };

  const innerW = Math.max(60, w - padX);
  const lines = estimateWrappedLineCount(node.label, fontSize, innerW);
  const lineH = Math.ceil(fontSize * 1.375);
  const padY = depth === 0 || node.shape === 'circle' ? 24 : node.shape === 'default' ? 16 : 20;
  const h = Math.max(baseH, lines * lineH + padY);
  return { w, h };
}

/**
 * Compute crisp multi-mode Mindmap layout (right-hand tree, balanced mindmap, or top-down org chart).
 */
export function layoutMindmap(
  ast: MindmapAST,
  mode: MindmapLayoutMode,
  collapsedUids: Set<string>,
  theme: DiagramTheme,
  searchQuery: string,
  dropTargetUid?: string,
  fullText = false,
): { nodes: Node<MindmapFlowNodeData>[]; edges: Edge[] } {
  const rfNodes: Node<MindmapFlowNodeData>[] = [];
  const rfEdges: Edge[] = [];
  const q = searchQuery.trim().toLowerCase();

  const H_GAP = 68;
  const V_GAP = 18;

  const isVisibleChildren = (node: MindmapNode) =>
    node.children.length > 0 && !collapsedUids.has(node.uid);

  const subtreeSpanCache = new Map<string, number>();

  const computeVerticalSpan = (node: MindmapNode, depth: number): number => {
    const { h } = measureMindmapNode(node, depth, fullText);
    if (!isVisibleChildren(node)) {
      subtreeSpanCache.set(node.uid, h);
      return h;
    }
    let total = 0;
    node.children.forEach((child, idx) => {
      total += computeVerticalSpan(child, depth + 1);
      if (idx > 0) total += V_GAP;
    });
    const span = Math.max(h, total);
    subtreeSpanCache.set(node.uid, span);
    return span;
  };

  const computeHorizontalSpan = (node: MindmapNode, depth: number): number => {
    const { w } = measureMindmapNode(node, depth, fullText);
    if (!isVisibleChildren(node)) {
      subtreeSpanCache.set(node.uid, w);
      return w;
    }
    let total = 0;
    node.children.forEach((child, idx) => {
      total += computeHorizontalSpan(child, depth + 1);
      if (idx > 0) total += 28;
    });
    const span = Math.max(w, total);
    subtreeSpanCache.set(node.uid, span);
    return span;
  };

  const addNodeAndEdge = (
    node: MindmapNode,
    parentUid: string | null,
    x: number,
    y: number,
    w: number,
    h: number,
    depth: number,
    branchIndex: number,
    side: 'left' | 'right' | 'center' | 'down',
  ) => {
    const collapsed = collapsedUids.has(node.uid);
    const hiddenChildCount = collapsed ? countDescendants(node) : 0;
    const isSearchMatch = Boolean(q && node.label.toLowerCase().includes(q));
    const palette = theme.branchPalette[branchIndex % theme.branchPalette.length];

    rfNodes.push({
      id: node.uid,
      type: 'mindmapNode',
      position: { x: Math.round(x), y: Math.round(y) },
      width: w,
      height: h,
      data: {
        node,
        depth,
        branchIndex,
        side,
        collapsed,
        hiddenChildCount,
        theme,
        isSearchMatch,
        isDropTarget: dropTargetUid === node.uid,
        fullText,
      },
    });

    if (parentUid) {
      let sourceHandle = 'right-source';
      let targetHandle = 'left-target';
      if (side === 'left') {
        sourceHandle = 'left-source';
        targetHandle = 'right-target';
      } else if (side === 'down') {
        sourceHandle = 'bottom-source';
        targetHandle = 'top-target';
      }

      rfEdges.push({
        id: `${parentUid}->${node.uid}`,
        source: parentUid,
        target: node.uid,
        sourceHandle,
        targetHandle,
        type: 'default',
        style: {
          stroke: node.style?.stroke ?? palette.edge,
          strokeWidth: depth === 1 ? 2.4 : 1.75,
        },
      });
    }
  };

  if (mode === 'down') {
    computeHorizontalSpan(ast.root, 0);
    const placeDown = (
      node: MindmapNode,
      parentUid: string | null,
      centerX: number,
      topY: number,
      depth: number,
      branchIndex: number,
    ) => {
      const { w, h } = measureMindmapNode(node, depth, fullText);
      addNodeAndEdge(node, parentUid, centerX - w / 2, topY, w, h, depth, branchIndex, 'down');
      if (!isVisibleChildren(node)) return;

      const totalW =
        node.children.reduce((acc, c) => acc + (subtreeSpanCache.get(c.uid) ?? 120), 0) +
        (node.children.length - 1) * 28;
      let cursorX = centerX - totalW / 2;
      node.children.forEach((child, i) => {
        const span = subtreeSpanCache.get(child.uid) ?? 120;
        const bIdx = depth === 0 ? i : branchIndex;
        placeDown(child, node.uid, cursorX + span / 2, topY + h + 64, depth + 1, bIdx);
        cursorX += span + 28;
      });
    };
    placeDown(ast.root, null, 0, 0, 0, 0);
    return { nodes: rfNodes, edges: rfEdges };
  }

  // Horizontal layout: 'right' or 'balanced'
  computeVerticalSpan(ast.root, 0);
  const rootDim = measureMindmapNode(ast.root, 0, fullText);

  const placeHorizontalBranch = (
    node: MindmapNode,
    parentUid: string,
    anchorX: number,
    centerY: number,
    depth: number,
    branchIndex: number,
    dir: 'right' | 'left',
  ) => {
    const { w, h } = measureMindmapNode(node, depth, fullText);
    const x = dir === 'right' ? anchorX : anchorX - w;
    const y = centerY - h / 2;
    addNodeAndEdge(node, parentUid, x, y, w, h, depth, branchIndex, dir);

    if (!isVisibleChildren(node)) return;
    const totalH =
      node.children.reduce((acc, c) => acc + (subtreeSpanCache.get(c.uid) ?? 40), 0) +
      (node.children.length - 1) * V_GAP;
    let cursorY = centerY - totalH / 2;

    const nextAnchorX = dir === 'right' ? x + w + H_GAP : x - H_GAP;
    node.children.forEach((child) => {
      const span = subtreeSpanCache.get(child.uid) ?? 40;
      placeHorizontalBranch(child, node.uid, nextAnchorX, cursorY + span / 2, depth + 1, branchIndex, dir);
      cursorY += span + V_GAP;
    });
  };

  addNodeAndEdge(
    ast.root,
    null,
    -rootDim.w / 2,
    -rootDim.h / 2,
    rootDim.w,
    rootDim.h,
    0,
    0,
    mode === 'balanced' ? 'center' : 'right',
  );

  if (!isVisibleChildren(ast.root)) {
    return { nodes: rfNodes, edges: rfEdges };
  }

  const children = ast.root.children;
  if (mode === 'right') {
    const totalH =
      children.reduce((acc, c) => acc + (subtreeSpanCache.get(c.uid) ?? 40), 0) +
      (children.length - 1) * (V_GAP + 6);
    let cursorY = -totalH / 2;
    const startX = rootDim.w / 2 + H_GAP + 14;
    children.forEach((child, idx) => {
      const span = subtreeSpanCache.get(child.uid) ?? 40;
      placeHorizontalBranch(child, ast.root.uid, startX, cursorY + span / 2, 1, idx, 'right');
      cursorY += span + V_GAP + 6;
    });
  } else {
    // Balanced split: half right, half left
    const splitIdx = Math.ceil(children.length / 2);
    const rightChildren = children.slice(0, splitIdx);
    const leftChildren = children.slice(splitIdx);

    const placeSide = (group: MindmapNode[], offsetIdx: number, dir: 'right' | 'left') => {
      if (group.length === 0) return;
      const totalH =
        group.reduce((acc, c) => acc + (subtreeSpanCache.get(c.uid) ?? 40), 0) +
        (group.length - 1) * (V_GAP + 8);
      let cursorY = -totalH / 2;
      const startX = dir === 'right' ? rootDim.w / 2 + H_GAP + 16 : -rootDim.w / 2 - H_GAP - 16;
      group.forEach((child, i) => {
        const span = subtreeSpanCache.get(child.uid) ?? 40;
        placeHorizontalBranch(child, ast.root.uid, startX, cursorY + span / 2, 1, offsetIdx + i, dir);
        cursorY += span + V_GAP + 8;
      });
    };

    placeSide(rightChildren, 0, 'right');
    placeSide(leftChildren, splitIdx, 'left');
  }

  return { nodes: rfNodes, edges: rfEdges };
}

export interface FlowchartRFNodeData extends Record<string, unknown> {
  node: FlowchartNode;
  direction: FlowchartAST['direction'];
  theme: DiagramTheme;
  isSearchMatch: boolean;
  isPinned: boolean;
  /** Show the whole label instead of clamping it to two lines */
  fullText: boolean;
  /** Inscribed text box width when full-text mode expands non-rectangular shapes */
  textBoxW?: number;
}

export interface FlowchartPoint {
  x: number;
  y: number;
}

export interface FlowchartRFEdgeData extends Record<string, unknown> {
  edge: FlowchartEdge;
  theme: DiagramTheme;
  isHorizontal: boolean;
  /** Dagre obstacle-avoiding polyline waypoints (undefined when either endpoint is manually pinned) */
  routedPoints?: FlowchartPoint[];
  /** Preferred label center coordinate snapped onto the routed curve */
  labelPoint?: FlowchartPoint;
}

export interface SubgraphRFNodeData extends Record<string, unknown> {
  subgraph: FlowchartSubgraph;
  theme: DiagramTheme;
}

/**
 * Decide whether a flowchart AST update warrants an automatic `fitView`
 * (e.g. direction switch or pasting a replacement diagram) while avoiding camera jumps
 * during minor incremental edits like renaming a node or pressing Tab/Enter.
 */
export function shouldAutoFitFlowchart(
  prev: { direction: FlowchartAST['direction']; nodeIds: Set<string> },
  next: { direction: FlowchartAST['direction']; nodeIds: Set<string> },
): boolean {
  if (prev.direction !== next.direction) return true;
  if (prev.nodeIds.size === 0 && next.nodeIds.size > 0) return true;

  let sharedCount = 0;
  for (const id of next.nodeIds) {
    if (prev.nodeIds.has(id)) sharedCount++;
  }
  const addedCount = next.nodeIds.size - sharedCount;
  const graphReplaced = prev.nodeIds.size > 0 && next.nodeIds.size >= 2 && sharedCount === 0;
  const bulkAdded = addedCount >= 3;
  return graphReplaced || bulkAdded;
}

/**
 * Split a Mermaid label on HTML `<br/>` / `<br>` / `<br />` tags or newline escapes.
 */
export function splitLabelLines(label: string): string[] {
  const normalized = label.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n');
  const lines = normalized.split('\n').map((part) => part.trim());
  return lines.length > 0 ? lines : [''];
}

export function measureFlowchartNode(
  node: FlowchartNode,
  fullText = false,
): { w: number; h: number; textBoxW?: number } {
  const COMPACT_MAX_LINES = 2;
  const lines = splitLabelLines(node.label);
  const fontSize = node.shape === 'diamond' ? 12.5 : 13;
  const lineWidths = lines.map((line) => estimateTextWidth(line, fontSize));
  const longestLineW = Math.max(0, ...lineWidths);
  const LINE_H = 19;

  if (node.shape === 'diamond') {
    const compactRawLines = lines.reduce(
      (sum, line) => sum + estimateWrappedLineCount(line, fontSize, 110),
      0,
    );
    if (!fullText || (compactRawLines <= 2 && longestLineW <= 110)) {
      const visibleLines = Math.min(COMPACT_MAX_LINES, compactRawLines);
      const side = Math.min(210, Math.max(106, longestLineW + 52));
      const h = Math.min(156, Math.max(Math.round(side * 0.72), visibleLines * LINE_H + 42));
      const w = Math.max(side, Math.round(h / 0.72));
      const boxW = Math.round(w * 0.54);
      return longestLineW > boxW ? { w, h, textBoxW: boxW } : { w, h };
    }
    const totalTextW = lineWidths.reduce((a, b) => a + b, 0);
    const textBoxW = Math.round(
      Math.min(220, Math.max(110, Math.sqrt(totalTextW * LINE_H * 1.4))),
    );
    const totalLines = lines.reduce(
      (sum, line) => sum + estimateWrappedLineCount(line, fontSize, textBoxW),
      0,
    );
    const textBoxH = totalLines * LINE_H;
    const w = Math.max(106, Math.ceil(textBoxW * 2.15 + 24));
    const h = Math.max(Math.round(w * 0.65), Math.ceil(textBoxH * 2.15 + 24));
    return { w, h, textBoxW };
  }

  if (node.shape === 'circle') {
    const compactRawLines = lines.reduce(
      (sum, line) => sum + estimateWrappedLineCount(line, fontSize, 104),
      0,
    );
    if (!fullText || (compactRawLines <= 2 && longestLineW + 36 <= 168)) {
      const visibleLines = Math.min(COMPACT_MAX_LINES, compactRawLines);
      const neededH = visibleLines * LINE_H + 34;
      const d = Math.min(168, Math.max(76, longestLineW + 36, neededH));
      return { w: d, h: d };
    }
    const totalTextW = lineWidths.reduce((a, b) => a + b, 0);
    const textBoxW = Math.round(
      Math.min(240, Math.max(96, Math.sqrt(totalTextW * LINE_H * 1.15))),
    );
    const totalLines = lines.reduce(
      (sum, line) => sum + estimateWrappedLineCount(line, fontSize, textBoxW),
      0,
    );
    const textBoxH = totalLines * LINE_H;
    const d = Math.max(76, Math.ceil(Math.hypot(textBoxW, textBoxH)) + 24);
    return { w: d, h: d, textBoxW };
  }

  const padX =
    node.shape === 'hexagon' || node.shape === 'parallelogram'
      ? 56
      : node.shape === 'stadium'
        ? 52
        : 40;
  const maxW = 280;
  const w = Math.min(maxW, Math.max(120, longestLineW + padX));
  const innerW = Math.max(80, w - padX);
  const rawTotalLines = lines.reduce(
    (sum, line) => sum + estimateWrappedLineCount(line, fontSize, innerW),
    0,
  );
  const isSlanted = node.shape === 'hexagon' || node.shape === 'parallelogram';
  const textBoxW = fullText && rawTotalLines > 2 && isSlanted ? Math.max(80, w - 64) : undefined;
  const effectiveLines = textBoxW
    ? lines.reduce((sum, line) => sum + estimateWrappedLineCount(line, fontSize, textBoxW), 0)
    : fullText
      ? rawTotalLines
      : Math.min(COMPACT_MAX_LINES, rawTotalLines);
  const basePadY = node.shape === 'cylinder' ? 32 : 24;
  const minH = node.shape === 'cylinder' ? 58 : 46;
  const h = Math.max(minH, effectiveLines * LINE_H + basePadY);
  return textBoxW ? { w, h, textBoxW } : { w, h };
}

function measureFlowchartEdgeLabel(label?: string): { width: number; height: number } {
  if (!label || !label.trim()) return { width: 0, height: 0 };
  const lines = splitLabelLines(label);
  const longest = Math.max(0, ...lines.map((l) => estimateTextWidth(l, 12)));
  return {
    // Extra horizontal clearance accounts for pill padding + arrowhead room
    width: Math.min(220, longest + 24),
    height: lines.length * 16 + 14,
  };
}

function snapToNonRectBoundary(
  box: { x: number; y: number; w: number; h: number },
  shape: FlowchartNode['shape'],
  toward: FlowchartPoint,
  fallback: FlowchartPoint,
): FlowchartPoint {
  if (shape !== 'diamond' && shape !== 'circle') {
    return fallback;
  }
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return fallback;

  const rx = box.w / 2;
  const ry = box.h / 2;

  let t = 0;
  if (shape === 'circle') {
    const denom = Math.hypot(dx / rx, dy / ry);
    t = denom > 0 ? 1 / denom : 0;
  } else {
    // Diamond boundary: |t*dx|/rx + |t*dy|/ry = 1
    const denom = Math.abs(dx) / rx + Math.abs(dy) / ry;
    t = denom > 0 ? 1 / denom : 0;
  }

  if (t <= 0 || t >= 1) return fallback;
  return {
    x: cx + dx * t,
    y: cy + dy * t,
  };
}

function dedupePolylinePoints(points: FlowchartPoint[]): FlowchartPoint[] {
  const out: FlowchartPoint[] = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1) {
      out.push({ x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 });
    }
  }
  return out;
}

/**
 * Build a C1-continuous smooth quadratic Bezier SVG path through Dagre's routed waypoints.
 */
export function buildSmoothDagrePath(points: FlowchartPoint[]): string {
  const pts = dedupePolylinePoints(points);
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 2; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x} ${pts[i].y} ${midX} ${midY}`;
  }
  const secondLast = pts[pts.length - 2];
  const last = pts[pts.length - 1];
  d += ` Q ${secondLast.x} ${secondLast.y} ${last.x} ${last.y}`;
  return d;
}

/**
 * Project a desired label coordinate (e.g. Dagre's obstacle-free edge label center)
 * onto the exact rendered smooth quadratic Bezier path so labels sit directly on the line.
 */
export function snapPointToSmoothDagrePath(
  points: FlowchartPoint[],
  target: FlowchartPoint,
): FlowchartPoint {
  const pts = dedupePolylinePoints(points);
  if (pts.length === 0) return target;
  if (pts.length === 1) return pts[0];

  if (pts.length === 2) {
    const [a, b] = pts;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0.15, Math.min(0.85, ((target.x - a.x) * dx + (target.y - a.y) * dy) / lenSq)) : 0.5;
    return { x: a.x + dx * t, y: a.y + dy * t };
  }

  // Build quadratic curve segments matching buildSmoothDagrePath
  const segments: Array<{ p0: FlowchartPoint; c: FlowchartPoint; p1: FlowchartPoint }> = [];
  let segStart = pts[0];
  for (let i = 1; i < pts.length - 2; i++) {
    const mid = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
    segments.push({ p0: segStart, c: pts[i], p1: mid });
    segStart = mid;
  }
  segments.push({
    p0: segStart,
    c: pts[pts.length - 2],
    p1: pts[pts.length - 1],
  });

  let best = target;
  let bestDistSq = Infinity;
  const steps = 16;
  for (let si = 0; si < segments.length; si++) {
    const { p0, c, p1 } = segments[si];
    for (let k = 0; k <= steps; k++) {
      // Avoid placing labels right on top of the node endpoints
      if (si === 0 && k < 2) continue;
      if (si === segments.length - 1 && k > steps - 2) continue;
      const t = k / steps;
      const mt = 1 - t;
      const x = mt * mt * p0.x + 2 * mt * t * c.x + t * t * p1.x;
      const y = mt * mt * p0.y + 2 * mt * t * c.y + t * t * p1.y;
      const dSq = (x - target.x) ** 2 + (y - target.y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
      }
    }
  }
  return best;
}

/**
 * Layout Flowchart AST via Dagre, honoring explicit manual positions (`%% @pos`),
 * reserving space for edge labels, preserving obstacle-avoiding routed edge waypoints,
 * and wrapping subgraph members with dynamically sized background containers.
 */
export function layoutFlowchart(
  ast: FlowchartAST,
  theme: DiagramTheme,
  searchQuery: string,
  fullText = false,
): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph({ compound: false, multigraph: true });
  const rankdir = ast.direction === 'TD' ? 'TB' : ast.direction;
  const isHorizontal = ast.direction === 'LR' || ast.direction === 'RL';
  g.setGraph({
    rankdir,
    nodesep: 48,
    ranksep: isHorizontal ? 76 : 72,
    edgesep: 24,
    marginx: 32,
    marginy: 32,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const dims = new Map<string, { w: number; h: number; textBoxW?: number }>();
  const nodeById = new Map<string, FlowchartNode>();
  for (const node of ast.nodes) {
    const d = measureFlowchartNode(node, fullText);
    dims.set(node.id, d);
    nodeById.set(node.id, node);
    g.setNode(node.id, { width: d.w, height: d.h });
  }
  for (const edge of ast.edges) {
    if (dims.has(edge.source) && dims.has(edge.target)) {
      const labelDim = measureFlowchartEdgeLabel(edge.label);
      g.setEdge(
        edge.source,
        edge.target,
        {
          width: labelDim.width,
          height: labelDim.height,
          labelpos: 'c',
          labeloffset: 6,
        },
        edge.id,
      );
    }
  }

  dagre.layout(g);

  const q = searchQuery.trim().toLowerCase();
  const positioned = new Map<string, { x: number; y: number; w: number; h: number }>();

  const nodeElements: Node<FlowchartRFNodeData>[] = ast.nodes.map((node) => {
    const d = dims.get(node.id) ?? { w: 140, h: 46 };
    const dagrePos = g.node(node.id);
    const autoX = dagrePos ? dagrePos.x - d.w / 2 : 0;
    const autoY = dagrePos ? dagrePos.y - d.h / 2 : 0;

    const x = node.manualPosition ? node.manualPosition.x : Math.round(autoX);
    const y = node.manualPosition ? node.manualPosition.y : Math.round(autoY);
    positioned.set(node.id, { x, y, w: d.w, h: d.h });

    return {
      id: node.id,
      type: 'flowchartNode',
      position: { x, y },
      width: d.w,
      height: d.h,
      zIndex: 10,
      data: {
        node,
        direction: ast.direction,
        theme,
        isSearchMatch: Boolean(q && node.label.toLowerCase().includes(q)),
        isPinned: Boolean(node.manualPosition),
        fullText,
        textBoxW: d.textBoxW,
      },
    };
  });

  // Compute bounding boxes for subgraphs (rendered underneath regular nodes)
  const subgraphElements: Node<SubgraphRFNodeData>[] = [];
  const getSubgraphMemberIds = (sgId: string): string[] => {
    const direct = ast.nodes.filter((n) => n.subgraphId === sgId).map((n) => n.id);
    const nested = ast.subgraphs
      .filter((child) => child.parentId === sgId)
      .flatMap((child) => getSubgraphMemberIds(child.id));
    return [...direct, ...nested];
  };

  ast.subgraphs.forEach((sg, idx) => {
    const memberIds = getSubgraphMemberIds(sg.id);
    const boxes = memberIds
      .map((id) => positioned.get(id))
      .filter((b): b is { x: number; y: number; w: number; h: number } => Boolean(b));

    let minX = 40 + idx * 40;
    let minY = 40 + idx * 40;
    let maxX = minX + 240;
    let maxY = minY + 140;

    if (boxes.length > 0) {
      const padX = 28;
      const padTop = 44;
      const padBottom = 24;
      minX = Math.min(...boxes.map((b) => b.x)) - padX;
      minY = Math.min(...boxes.map((b) => b.y)) - padTop;
      maxX = Math.max(...boxes.map((b) => b.x + b.w)) + padX;
      maxY = Math.max(...boxes.map((b) => b.y + b.h)) + padBottom;
    }

    subgraphElements.push({
      id: `sg:${sg.id}`,
      type: 'subgraphNode',
      position: { x: Math.round(minX), y: Math.round(minY) },
      draggable: false,
      selectable: true,
      zIndex: -10 + idx,
      style: {
        width: Math.round(maxX - minX),
        height: Math.round(maxY - minY),
      },
      data: {
        subgraph: sg,
        theme,
      },
    });
  });

  const sourcePos =
    ast.direction === 'LR'
      ? Position.Right
      : ast.direction === 'RL'
        ? Position.Left
        : ast.direction === 'BT'
          ? Position.Top
          : Position.Bottom;
  const targetPos =
    ast.direction === 'LR'
      ? Position.Left
      : ast.direction === 'RL'
        ? Position.Right
        : ast.direction === 'BT'
          ? Position.Bottom
          : Position.Top;

  const edgeElements: Edge<FlowchartRFEdgeData>[] = ast.edges.map((edge: FlowchartEdge) => {
    const stroke = edge.color ?? theme.flowEdgeColor;
    const isDotted = edge.edgeStyle === 'dotted-arrow' || edge.edgeStyle === 'dotted-line';
    const isThick = edge.edgeStyle === 'thick-arrow' || edge.edgeStyle === 'thick-line';
    const hasEndArrow =
      edge.edgeStyle === 'arrow' ||
      edge.edgeStyle === 'dotted-arrow' ||
      edge.edgeStyle === 'thick-arrow' ||
      edge.edgeStyle === 'bi-arrow';
    const hasStartArrow = edge.edgeStyle === 'bi-arrow';

    const srcNode = nodeById.get(edge.source);
    const tgtNode = nodeById.get(edge.target);
    const srcBox = positioned.get(edge.source);
    const tgtBox = positioned.get(edge.target);
    const canUseDagreRoute = Boolean(
      srcNode && tgtNode && srcBox && tgtBox && !srcNode.manualPosition && !tgtNode.manualPosition,
    );

    let routedPoints: FlowchartPoint[] | undefined;
    let labelPoint: FlowchartPoint | undefined;

    if (canUseDagreRoute && srcNode && tgtNode && srcBox && tgtBox) {
      const dagreEdge = g.edge({ v: edge.source, w: edge.target, name: edge.id }) as
        | { points?: FlowchartPoint[]; x?: number; y?: number }
        | undefined;
      if (dagreEdge?.points && dagreEdge.points.length >= 2) {
        const pts = dagreEdge.points.map((p) => ({ x: p.x, y: p.y }));
        pts[0] = snapToNonRectBoundary(srcBox, srcNode.shape, pts[1], pts[0]);
        pts[pts.length - 1] = snapToNonRectBoundary(
          tgtBox,
          tgtNode.shape,
          pts[pts.length - 2],
          pts[pts.length - 1],
        );
        routedPoints = dedupePolylinePoints(pts);

        if (edge.label && edge.label.trim()) {
          const preferred =
            typeof dagreEdge.x === 'number' && typeof dagreEdge.y === 'number'
              ? { x: dagreEdge.x, y: dagreEdge.y }
              : routedPoints[Math.floor(routedPoints.length / 2)];
          labelPoint = snapPointToSmoothDagrePath(routedPoints, preferred);
        }
      }
    }

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: sourcePos,
      targetHandle: targetPos,
      label: edge.label,
      type: 'flowchartEdge',
      animated: false,
      style: {
        stroke,
        strokeWidth: isThick ? 3.2 : 1.9,
        strokeDasharray: isDotted ? '6 4' : undefined,
      },
      markerEnd: hasEndArrow
        ? { type: MarkerType.ArrowClosed, color: stroke, width: 18, height: 18 }
        : undefined,
      markerStart: hasStartArrow
        ? { type: MarkerType.ArrowClosed, color: stroke, width: 18, height: 18 }
        : undefined,
      data: {
        edge,
        theme,
        isHorizontal,
        routedPoints,
        labelPoint,
      },
    };
  });

  return {
    nodes: [...subgraphElements, ...nodeElements],
    edges: edgeElements,
  };
}
