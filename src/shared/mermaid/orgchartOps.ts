import type { NodeVisualStyle, OrgChartAST, OrgChartDirection, OrgChartNode } from '../types';

export function cloneOrgChartNode(node: OrgChartNode): OrgChartNode {
  return {
    ...node,
    style: node.style ? { ...node.style } : undefined,
    children: node.children.map(cloneOrgChartNode),
  };
}

export function cloneOrgChartAST(ast: OrgChartAST): OrgChartAST {
  return {
    ...ast,
    leadingLines: [...ast.leadingLines],
    root: cloneOrgChartNode(ast.root),
    extraLines: [...ast.extraLines],
    warnings: ast.warnings.map((w) => ({ ...w })),
  };
}

export function findOrgChartNode(
  root: OrgChartNode,
  id: string,
  parent: OrgChartNode | null = null,
): { node: OrgChartNode; parent: OrgChartNode | null; index: number } | null {
  if (root.id === id) {
    const index = parent ? parent.children.findIndex((c) => c.id === id) : 0;
    return { node: root, parent, index };
  }
  for (let i = 0; i < root.children.length; i++) {
    const found = findOrgChartNode(root.children[i], id, root);
    if (found) return found;
  }
  return null;
}

export function isOrgChartDescendant(ancestor: OrgChartNode, targetId: string): boolean {
  for (const child of ancestor.children) {
    if (child.id === targetId || isOrgChartDescendant(child, targetId)) return true;
  }
  return false;
}

export function countOrgChartNodes(node: OrgChartNode): number {
  let count = 1;
  for (const c of node.children) count += countOrgChartNodes(c);
  return count;
}

export function listAllOrgChartNodes(node: OrgChartNode): OrgChartNode[] {
  const out: OrgChartNode[] = [node];
  for (const c of node.children) out.push(...listAllOrgChartNodes(c));
  return out;
}

function generateNextOrgId(root: OrgChartNode): string {
  const used = new Set(listAllOrgChartNodes(root).map((n) => n.id));
  let idx = used.size + 1;
  while (used.has(`M${idx}`)) idx++;
  return `M${idx}`;
}

export function setOrgChartDirection(ast: OrgChartAST, direction: OrgChartDirection): OrgChartAST {
  const next = cloneOrgChartAST(ast);
  next.direction = direction;
  return next;
}

export function addOrgChartChild(
  ast: OrgChartAST,
  parentId: string,
  name = '新成员',
  role?: string,
): { ast: OrgChartAST; newNodeId: string } {
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, parentId);
  const target = found ? found.node : next.root;
  const newNodeId = generateNextOrgId(next.root);
  target.children.push({
    id: newNodeId,
    name,
    role,
    children: [],
  });
  return { ast: next, newNodeId };
}

export function addOrgChartSibling(
  ast: OrgChartAST,
  siblingId: string,
  name = '新成员',
  role?: string,
): { ast: OrgChartAST; newNodeId: string } {
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, siblingId);
  if (!found || !found.parent) {
    return addOrgChartChild(ast, next.root.id, name, role);
  }
  const newNodeId = generateNextOrgId(next.root);
  found.parent.children.splice(found.index + 1, 0, {
    id: newNodeId,
    name,
    role,
    children: [],
  });
  return { ast: next, newNodeId };
}

export function updateOrgChartNode(
  ast: OrgChartAST,
  nodeId: string,
  patch: Partial<{ name: string; role: string | undefined; style: NodeVisualStyle | undefined }>,
): OrgChartAST {
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, nodeId);
  if (!found) return ast;

  if (patch.name !== undefined) found.node.name = patch.name;
  if ('role' in patch) found.node.role = patch.role?.trim() || undefined;
  if ('style' in patch) {
    if (!patch.style) {
      found.node.style = undefined;
    } else {
      const merged: NodeVisualStyle = { ...found.node.style, ...patch.style };
      if (!merged.fill && !merged.stroke && !merged.color && !merged.strokeWidth) {
        found.node.style = undefined;
      } else {
        found.node.style = merged;
      }
    }
  }
  return next;
}

export function reparentOrgChartNode(
  ast: OrgChartAST,
  nodeId: string,
  newParentId: string,
): OrgChartAST {
  if (nodeId === ast.root.id || nodeId === newParentId) return ast;
  const next = cloneOrgChartAST(ast);
  const source = findOrgChartNode(next.root, nodeId);
  const target = findOrgChartNode(next.root, newParentId);
  if (!source || !source.parent || !target) return ast;
  if (source.parent.id === target.node.id) return ast;
  if (isOrgChartDescendant(source.node, newParentId)) return ast;

  source.parent.children.splice(source.index, 1);
  target.node.children.push(source.node);
  return next;
}

export function moveOrgChartNodeOrder(
  ast: OrgChartAST,
  nodeId: string,
  direction: 'prev' | 'next',
): OrgChartAST {
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, nodeId);
  if (!found || !found.parent) return ast;
  const siblings = found.parent.children;
  const targetIdx = direction === 'prev' ? found.index - 1 : found.index + 1;
  if (targetIdx < 0 || targetIdx >= siblings.length) return ast;
  const [item] = siblings.splice(found.index, 1);
  siblings.splice(targetIdx, 0, item);
  return next;
}

export function promoteOrgChartNode(ast: OrgChartAST, nodeId: string): OrgChartAST {
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, nodeId);
  if (!found || !found.parent) return ast;
  const parentFound = findOrgChartNode(next.root, found.parent.id);
  if (!parentFound || !parentFound.parent) return ast;

  found.parent.children.splice(found.index, 1);
  parentFound.parent.children.splice(parentFound.index + 1, 0, found.node);
  return next;
}

export function deleteOrgChartNode(
  ast: OrgChartAST,
  nodeId: string,
): { ast: OrgChartAST; nextSelectId: string } {
  if (ast.root.id === nodeId) {
    return { ast, nextSelectId: ast.root.id };
  }
  const next = cloneOrgChartAST(ast);
  const found = findOrgChartNode(next.root, nodeId);
  if (!found || !found.parent) {
    return { ast: next, nextSelectId: next.root.id };
  }
  found.parent.children.splice(found.index, 1);
  const sibling = found.parent.children[Math.max(0, found.index - 1)];
  return {
    ast: next,
    nextSelectId: sibling ? sibling.id : found.parent.id,
  };
}
