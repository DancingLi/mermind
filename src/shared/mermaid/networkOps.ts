import type {
  NetworkAST,
  NetworkEdge,
  NetworkEdgeStyle,
  NetworkNode,
  NetworkNodeShape,
  NetworkNodeSize,
  NodeVisualStyle,
} from '../types';

/** Shape given to nodes created from the canvas, toolbar, or keyboard when none is requested. */
export const DEFAULT_NEW_NETWORK_NODE_SHAPE: NetworkNodeShape = 'oval';

export function cloneNetworkAST(ast: NetworkAST): NetworkAST {
  return {
    ...ast,
    leadingLines: [...ast.leadingLines],
    nodes: ast.nodes.map((n) => ({
      ...n,
      style: n.style ? { ...n.style } : undefined,
      manualPosition: n.manualPosition ? { ...n.manualPosition } : undefined,
    })),
    edges: ast.edges.map((e) => ({ ...e })),
    extraLines: [...ast.extraLines],
    warnings: ast.warnings.map((w) => ({ ...w })),
  };
}

function generateNextNetworkNodeId(ast: NetworkAST): string {
  const used = new Set(ast.nodes.map((n) => n.id));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const ch of letters) {
    if (!used.has(ch)) return ch;
  }
  let idx = ast.nodes.length + 1;
  while (used.has(`N${idx}`)) idx++;
  return `N${idx}`;
}

function reindexNetworkEdges(ast: NetworkAST): Map<string, string> {
  const map = new Map<string, string>();
  ast.edges.forEach((e, idx) => {
    const nextId = `ne_${idx + 1}`;
    map.set(e.id, nextId);
    e.id = nextId;
  });
  return map;
}

export function addNetworkNode(
  ast: NetworkAST,
  options?: {
    label?: string;
    shape?: NetworkNodeShape;
    size?: NetworkNodeSize;
    position?: { x: number; y: number };
    connectFromId?: string;
    edgeLabel?: string;
    edgeStyle?: NetworkEdgeStyle;
  },
): { ast: NetworkAST; newNodeId: string; newEdgeId?: string } {
  const next = cloneNetworkAST(ast);
  const newNodeId = generateNextNetworkNodeId(next);

  const node: NetworkNode = {
    id: newNodeId,
    label: options?.label ?? '新概念',
    shape: options?.shape ?? DEFAULT_NEW_NETWORK_NODE_SHAPE,
    size: options?.size ?? 'md',
    manualPosition: options?.position
      ? { x: Math.round(options.position.x), y: Math.round(options.position.y) }
      : undefined,
  };
  next.nodes.push(node);

  let newEdgeId: string | undefined;
  if (options?.connectFromId && next.nodes.some((n) => n.id === options.connectFromId)) {
    const sentinel = '__ne_new__';
    next.edges.push({
      id: sentinel,
      source: options.connectFromId,
      target: newNodeId,
      label: options.edgeLabel?.trim() || undefined,
      edgeStyle: options.edgeStyle ?? 'line',
    });
    const edgeMap = reindexNetworkEdges(next);
    newEdgeId = edgeMap.get(sentinel);
  }

  return { ast: next, newNodeId, newEdgeId };
}

export function updateNetworkNode(
  ast: NetworkAST,
  nodeId: string,
  patch: Partial<{
    label: string;
    shape: NetworkNodeShape;
    size: NetworkNodeSize;
    style: NodeVisualStyle | undefined;
  }>,
): NetworkAST {
  const next = cloneNetworkAST(ast);
  const node = next.nodes.find((n) => n.id === nodeId);
  if (!node) return ast;

  if (patch.label !== undefined) node.label = patch.label;
  if (patch.shape !== undefined) node.shape = patch.shape;
  if (patch.size !== undefined) node.size = patch.size;
  if ('style' in patch) {
    if (!patch.style) {
      node.style = undefined;
    } else {
      const merged: NodeVisualStyle = { ...node.style, ...patch.style };
      if (!merged.fill && !merged.stroke && !merged.color && !merged.strokeWidth) {
        node.style = undefined;
      } else {
        node.style = merged;
      }
    }
  }
  return next;
}

export function setNetworkNodePosition(
  ast: NetworkAST,
  nodeId: string,
  position: { x: number; y: number },
): NetworkAST {
  const next = cloneNetworkAST(ast);
  const node = next.nodes.find((n) => n.id === nodeId);
  if (!node) return ast;
  node.manualPosition = { x: Math.round(position.x), y: Math.round(position.y) };
  return next;
}

export function setAllNetworkNodePositions(
  ast: NetworkAST,
  positions: Map<string, { x: number; y: number }>,
): NetworkAST {
  const next = cloneNetworkAST(ast);
  for (const node of next.nodes) {
    const pos = positions.get(node.id);
    if (pos) {
      node.manualPosition = { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
  }
  return next;
}

export function clearAllNetworkManualPositions(ast: NetworkAST): NetworkAST {
  const next = cloneNetworkAST(ast);
  for (const node of next.nodes) {
    node.manualPosition = undefined;
  }
  return next;
}

export function deleteNetworkNode(
  ast: NetworkAST,
  nodeId: string,
): { ast: NetworkAST; nextSelectId?: string } {
  const next = cloneNetworkAST(ast);
  const idx = next.nodes.findIndex((n) => n.id === nodeId);
  if (idx === -1) return { ast, nextSelectId: undefined };

  next.nodes.splice(idx, 1);
  next.edges = next.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
  reindexNetworkEdges(next);

  const neighbor = next.nodes[Math.max(0, idx - 1)];
  return { ast: next, nextSelectId: neighbor?.id };
}

export function addNetworkEdge(
  ast: NetworkAST,
  source: string,
  target: string,
  options?: { label?: string; edgeStyle?: NetworkEdgeStyle },
): { ast: NetworkAST; newEdgeId: string } {
  if (source === target) {
    return { ast, newEdgeId: '' };
  }
  const next = cloneNetworkAST(ast);
  if (!next.nodes.some((n) => n.id === source) || !next.nodes.some((n) => n.id === target)) {
    return { ast, newEdgeId: '' };
  }

  // Avoid creating duplicate identical undirected edge if one already exists without label
  const existing = next.edges.find(
    (e) =>
      ((e.source === source && e.target === target) || (e.source === target && e.target === source)) &&
      !e.label &&
      !(options?.label && options.label.trim()),
  );
  if (existing) {
    return { ast, newEdgeId: existing.id };
  }

  const sentinel = '__ne_new__';
  next.edges.push({
    id: sentinel,
    source,
    target,
    label: options?.label?.trim() || undefined,
    edgeStyle: options?.edgeStyle ?? 'line',
  });
  const edgeMap = reindexNetworkEdges(next);
  return {
    ast: next,
    newEdgeId: edgeMap.get(sentinel) ?? `ne_${next.edges.length}`,
  };
}

export function updateNetworkEdge(
  ast: NetworkAST,
  edgeId: string,
  patch: Partial<{
    label: string | undefined;
    edgeStyle: NetworkEdgeStyle;
    color: string | undefined;
  }>,
): NetworkAST {
  const next = cloneNetworkAST(ast);
  const edge = next.edges.find((e) => e.id === edgeId);
  if (!edge) return ast;

  if ('label' in patch) edge.label = patch.label?.trim() || undefined;
  if (patch.edgeStyle !== undefined) edge.edgeStyle = patch.edgeStyle;
  if ('color' in patch) edge.color = patch.color || undefined;

  return next;
}

export function deleteNetworkEdge(ast: NetworkAST, edgeId: string): NetworkAST {
  const next = cloneNetworkAST(ast);
  const idx = next.edges.findIndex((e) => e.id === edgeId);
  if (idx === -1) return ast;
  next.edges.splice(idx, 1);
  reindexNetworkEdges(next);
  return next;
}

export function findNetworkNode(ast: NetworkAST, nodeId?: string): NetworkNode | undefined {
  if (!nodeId) return undefined;
  return ast.nodes.find((n) => n.id === nodeId);
}

export function findNetworkEdge(ast: NetworkAST, edgeId?: string): NetworkEdge | undefined {
  if (!edgeId) return undefined;
  return ast.edges.find((e) => e.id === edgeId);
}
