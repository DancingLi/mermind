import { describe, expect, it } from 'vitest';
import { detectDiagramKind } from '@shared/mermaid/detect';
import { parseNetwork } from '@shared/mermaid/networkParser';
import { serializeNetwork } from '@shared/mermaid/networkSerializer';
import {
  addNetworkEdge,
  addNetworkNode,
  clearAllNetworkManualPositions,
  deleteNetworkEdge,
  deleteNetworkNode,
  setNetworkNodePosition,
  updateNetworkEdge,
  updateNetworkNode,
} from '@shared/mermaid/networkOps';
import {
  computeNetworkPositions,
  getNetworkPerimeterPoint,
  measureNetworkNode,
} from '../src/renderer/utils/networkLayout';

describe('Network / Concept Graph parser, serializer, AST ops & geometry', () => {
  const sample = `%% @network
graph TD
  A((Top Left))
  B((Top Hub))
  C((Core))
  D((Left Leaf))
  E((Mid Left))
  F((Right Mid))
  G((Bottom Left))
  H((Bottom Right))
  A --- B
  B ---|XXX| D
  B --- C
  D --- E
  E --- C
  C --- F
  F --- G
  F --- H
  G ---|XXX| H
  %% @size C:lg
  %% @pos C:300,200`;

  it('detects %% @network distinctly from standard flowcharts and parses cycles, labels, sizes, and positions', () => {
    expect(detectDiagramKind(sample)).toEqual({ kind: 'network', rawType: 'network' });
    expect(detectDiagramKind('graph TD\n  A --- B')).toEqual({ kind: 'flowchart', rawType: 'graph' });

    const parsed = parseNetwork(sample);
    expect(parsed.ok).toBe(true);
    const ast = parsed.ast!;
    expect(ast.nodes).toHaveLength(8);
    expect(ast.edges).toHaveLength(9);
    expect(ast.nodes.find((n) => n.id === 'C')?.size).toBe('lg');
    expect(ast.nodes.find((n) => n.id === 'C')?.manualPosition).toEqual({ x: 300, y: 200 });
    expect(ast.edges.filter((e) => e.label === 'XXX')).toHaveLength(2);
    expect(ast.edges.every((e) => e.edgeStyle === 'line')).toBe(true);
  });

  it('supports adding/editing/positioning/deleting nodes & edges and round-trips cleanly', () => {
    let ast = parseNetwork(sample).ast!;

    const added = addNetworkNode(ast, {
      label: '新节点',
      shape: 'oval',
      size: 'sm',
      position: { x: 420, y: 520 },
      connectFromId: 'H',
      edgeLabel: '关联说明',
      edgeStyle: 'line',
    });
    ast = added.ast;
    expect(ast.nodes).toHaveLength(9);
    expect(ast.edges).toHaveLength(10);

    ast = updateNetworkNode(ast, added.newNodeId, {
      label: '更新节点',
      size: 'lg',
      style: { fill: '#dbeafe', stroke: '#2563eb', color: '#1e3a8a' },
    });
    ast = setNetworkNodePosition(ast, added.newNodeId, { x: 460, y: 510 });

    const linked = addNetworkEdge(ast, 'A', added.newNodeId, {
      label: '跨分支连接',
      edgeStyle: 'dotted-line',
    });
    ast = linked.ast;
    ast = updateNetworkEdge(ast, linked.newEdgeId, {
      label: '跨分支标注',
      color: '#0d9488',
    });

    const code = serializeNetwork(ast);
    expect(code).toContain('%% @network');
    expect(code).toContain('---');
    expect(code).toContain('-.-|跨分支标注|');
    expect(code).toContain(`%% @size ${added.newNodeId}:lg`);
    expect(code).toContain(`%% @pos ${added.newNodeId}:460,510`);

    const reparsed = parseNetwork(code);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.nodes).toHaveLength(9);
    expect(reparsed.ast!.edges).toHaveLength(11);
    const crossEdge = reparsed.ast!.edges.find((e) => e.label === '跨分支标注');
    expect(crossEdge?.edgeStyle).toBe('dotted-line');
    expect(crossEdge?.color).toBe('#0d9488');

    // Clear manual positions
    const cleared = clearAllNetworkManualPositions(reparsed.ast!);
    expect(cleared.nodes.every((n) => n.manualPosition === undefined)).toBe(true);

    // Delete edge & node
    const afterEdgeDel = deleteNetworkEdge(cleared, crossEdge!.id);
    expect(afterEdgeDel.edges).toHaveLength(10);
    const afterNodeDel = deleteNetworkNode(afterEdgeDel, added.newNodeId);
    expect(afterNodeDel.ast.nodes).toHaveLength(8);
    expect(afterNodeDel.ast.edges).toHaveLength(9);
  });

  it('computes exact 360-degree ellipse perimeter intersections and deterministic organic layout', () => {
    const center = { x: 100, y: 100 };
    const circle = { w: 80, h: 80 };
    // Right (0 deg): x = 100 + 40 + 1.5 = 141.5
    const rightPt = getNetworkPerimeterPoint(center, circle, 'circle', { x: 300, y: 100 }, 1.5);
    expect(rightPt.x).toBeCloseTo(141.5, 3);
    expect(rightPt.y).toBeCloseTo(100, 3);

    // 45 deg diagonal on an oval (rx = 61.5, ry = 31.5)
    const oval = { w: 120, h: 60 };
    const diagPt = getNetworkPerimeterPoint(center, oval, 'oval', { x: 200, y: 200 }, 1.5);
    const nx = (diagPt.x - center.x) / (oval.w / 2 + 1.5);
    const ny = (diagPt.y - center.y) / (oval.h / 2 + 1.5);
    expect(nx * nx + ny * ny).toBeCloseTo(1, 4);

    // Organic layout keeps pinned nodes fixed and spaces unpinned nodes deterministically
    const ast = parseNetwork(sample).ast!;
    const pos1 = computeNetworkPositions(ast, false);
    const pos2 = computeNetworkPositions(ast, false);
    expect(pos1.get('C')).toEqual({ x: 300, y: 200 });
    expect(pos1.get('A')).toEqual(pos2.get('A'));

    // Larger size yields bigger circle dimensions
    const smDim = measureNetworkNode({ id: '1', label: 'A', shape: 'circle', size: 'sm' });
    const lgDim = measureNetworkNode({ id: '2', label: 'A', shape: 'circle', size: 'lg' });
    expect(lgDim.w).toBeGreaterThan(smDim.w);
  });

  it('creates new nodes as ovals unless another shape is requested', () => {
    const ast = parseNetwork(sample).ast!;
    const plain = addNetworkNode(ast, { label: 'Fresh' });
    expect(plain.ast.nodes.find((n) => n.id === plain.newNodeId)?.shape).toBe('oval');
    expect(serializeNetwork(plain.ast)).toContain(`${plain.newNodeId}([Fresh])`);

    const circle = addNetworkNode(ast, { label: 'Round', shape: 'circle' });
    expect(circle.ast.nodes.find((n) => n.id === circle.newNodeId)?.shape).toBe('circle');
  });

  it('grows nodes in full-text mode so long labels are not clamped', () => {
    const long = '这是一段非常长的概念说明文字，用来验证完整显示模式下节点会自动变大并容纳全部内容';
    for (const shape of ['oval', 'circle', 'rect'] as const) {
      const node = { id: 'X', label: long, shape, size: 'md' as const };
      const compact = measureNetworkNode(node);
      const full = measureNetworkNode(node, true);
      expect(full.h).toBeGreaterThan(compact.h);
      expect(full.textBoxW).toBeGreaterThan(0);
      if (shape === 'circle') expect(full.w).toBe(full.h);
    }

    // Short labels keep their compact size
    const short = { id: 'Y', label: 'Hi', shape: 'oval' as const, size: 'md' as const };
    expect(measureNetworkNode(short, true)).toMatchObject(measureNetworkNode(short));
  });
});
