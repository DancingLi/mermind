import { Position, type Edge, type Node } from '@xyflow/react';
import type { OrgChartAST, OrgChartDirection, OrgChartNode } from '@shared/types';
import type { DiagramTheme } from '../themes/themes';
import { estimateTextWidth, estimateWrappedLines } from './layout';

export interface OrgChartFlowNodeData extends Record<string, unknown> {
  node: OrgChartNode;
  depth: number;
  branchIndex: number;
  direction: OrgChartDirection;
  collapsed: boolean;
  hiddenChildCount: number;
  theme: DiagramTheme;
  isSearchMatch: boolean;
  isDropTarget: boolean;
  /** Wrap long names and roles instead of truncating them */
  fullText: boolean;
}

function countDescendants(node: OrgChartNode): number {
  let total = 0;
  for (const c of node.children) {
    total += 1 + countDescendants(c);
  }
  return total;
}

export function measureOrgCard(
  node: OrgChartNode,
  depth: number,
  fullText = false,
): { w: number; h: number } {
  const nameW = estimateTextWidth(node.name, depth === 0 ? 15 : 13.5);
  const roleW = node.role ? estimateTextWidth(node.role, 11.5) : 0;
  const w = Math.min(240, Math.max(148, Math.max(nameW, roleW) + 38));
  const h = node.role ? 66 : 48;
  if (!fullText) return { w, h };

  // Card padding (px-3.5) and borders leave this much room for the text
  const innerW = w - 32;
  const nameLineH = depth === 0 ? 20 : 19;
  const roleLineH = 16.5;
  const textH =
    estimateWrappedLines(nameW, innerW) * nameLineH +
    (node.role ? 2 + estimateWrappedLines(roleW, innerW) * roleLineH : 0);
  return { w, h: Math.max(h, Math.ceil(textH + 18)) };
}

export function layoutOrgChart(
  ast: OrgChartAST,
  collapsedIds: Set<string>,
  theme: DiagramTheme,
  searchQuery: string,
  dropTargetId?: string,
  fullText = false,
): { nodes: Node<OrgChartFlowNodeData>[]; edges: Edge[] } {
  const rfNodes: Node<OrgChartFlowNodeData>[] = [];
  const rfEdges: Edge[] = [];
  const q = searchQuery.trim().toLowerCase();
  const dir = ast.direction || 'TD';

  const H_GAP = 34;
  const V_GAP = 64;
  const LR_H_GAP = 72;
  const LR_V_GAP = 22;

  const isVisibleChildren = (node: OrgChartNode) =>
    node.children.length > 0 && !collapsedIds.has(node.id);

  const spanCache = new Map<string, number>();

  const computeHorizontalSpan = (node: OrgChartNode, depth: number): number => {
    const { w } = measureOrgCard(node, depth, fullText);
    if (!isVisibleChildren(node)) {
      spanCache.set(node.id, w);
      return w;
    }
    let total = 0;
    node.children.forEach((child, idx) => {
      total += computeHorizontalSpan(child, depth + 1);
      if (idx > 0) total += H_GAP;
    });
    const span = Math.max(w, total);
    spanCache.set(node.id, span);
    return span;
  };

  const computeVerticalSpan = (node: OrgChartNode, depth: number): number => {
    const { h } = measureOrgCard(node, depth, fullText);
    if (!isVisibleChildren(node)) {
      spanCache.set(node.id, h);
      return h;
    }
    let total = 0;
    node.children.forEach((child, idx) => {
      total += computeVerticalSpan(child, depth + 1);
      if (idx > 0) total += LR_V_GAP;
    });
    const span = Math.max(h, total);
    spanCache.set(node.id, span);
    return span;
  };

  const addNodeAndEdge = (
    node: OrgChartNode,
    parentId: string | null,
    x: number,
    y: number,
    w: number,
    h: number,
    depth: number,
    branchIndex: number,
  ) => {
    const collapsed = collapsedIds.has(node.id);
    const isSearchMatch =
      q.length > 0 &&
      (node.name.toLowerCase().includes(q) ||
        (node.role?.toLowerCase().includes(q) ?? false));

    rfNodes.push({
      id: node.id,
      type: 'orgNode',
      position: { x, y },
      width: w,
      height: h,
      sourcePosition: dir === 'LR' ? Position.Right : Position.Bottom,
      targetPosition: dir === 'LR' ? Position.Left : Position.Top,
      data: {
        node,
        depth,
        branchIndex,
        direction: dir,
        collapsed,
        hiddenChildCount: collapsed ? countDescendants(node) : 0,
        theme,
        isSearchMatch,
        isDropTarget: dropTargetId === node.id,
        fullText,
      },
    });

    if (parentId) {
      const palette = theme.branchPalette[branchIndex % theme.branchPalette.length];
      rfEdges.push({
        id: `org_e_${parentId}_${node.id}`,
        source: parentId,
        target: node.id,
        sourceHandle: dir === 'LR' ? 'right-source' : 'bottom-source',
        targetHandle: dir === 'LR' ? 'left-target' : 'top-target',
        type: 'smoothstep',
        style: {
          stroke: palette.edge,
          strokeWidth: depth === 1 ? 2.2 : 1.75,
        },
      });
    }
  };

  if (dir === 'TD') {
    const totalSpan = computeHorizontalSpan(ast.root, 0);
    const placeTD = (
      node: OrgChartNode,
      parentId: string | null,
      leftX: number,
      topY: number,
      depth: number,
      branchIndex: number,
    ) => {
      const { w, h } = measureOrgCard(node, depth, fullText);
      const span = spanCache.get(node.id) ?? w;
      const x = leftX + (span - w) / 2;
      addNodeAndEdge(node, parentId, x, topY, w, h, depth, branchIndex);

      if (!isVisibleChildren(node)) return;
      let childrenWidth = 0;
      node.children.forEach((c, idx) => {
        childrenWidth += spanCache.get(c.id) ?? 150;
        if (idx > 0) childrenWidth += H_GAP;
      });
      let cursorX = leftX + (span - childrenWidth) / 2;
      node.children.forEach((child, idx) => {
        const cSpan = spanCache.get(child.id) ?? 150;
        const bIdx = depth === 0 ? idx : branchIndex;
        placeTD(child, node.id, cursorX, topY + h + V_GAP, depth + 1, bIdx);
        cursorX += cSpan + H_GAP;
      });
    };
    placeTD(ast.root, null, -totalSpan / 2, 0, 0, 0);
  } else {
    const totalSpan = computeVerticalSpan(ast.root, 0);
    const placeLR = (
      node: OrgChartNode,
      parentId: string | null,
      leftX: number,
      topY: number,
      depth: number,
      branchIndex: number,
    ) => {
      const { w, h } = measureOrgCard(node, depth, fullText);
      const span = spanCache.get(node.id) ?? h;
      const y = topY + (span - h) / 2;
      addNodeAndEdge(node, parentId, leftX, y, w, h, depth, branchIndex);

      if (!isVisibleChildren(node)) return;
      let childrenHeight = 0;
      node.children.forEach((c, idx) => {
        childrenHeight += spanCache.get(c.id) ?? 60;
        if (idx > 0) childrenHeight += LR_V_GAP;
      });
      let cursorY = topY + (span - childrenHeight) / 2;
      node.children.forEach((child, idx) => {
        const cSpan = spanCache.get(child.id) ?? 60;
        const bIdx = depth === 0 ? idx : branchIndex;
        placeLR(child, node.id, leftX + w + LR_H_GAP, cursorY, depth + 1, bIdx);
        cursorY += cSpan + LR_V_GAP;
      });
    };
    placeLR(ast.root, null, 0, -totalSpan / 2, 0, 0);
  }

  return { nodes: rfNodes, edges: rfEdges };
}
