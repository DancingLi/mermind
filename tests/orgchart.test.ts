import { describe, expect, it } from 'vitest';
import { parseOrgChart } from '@shared/mermaid/orgchartParser';
import { serializeOrgChart } from '@shared/mermaid/orgchartSerializer';
import {
  addOrgChartChild,
  addOrgChartSibling,
  countOrgChartNodes,
  deleteOrgChartNode,
  moveOrgChartNodeOrder,
  promoteOrgChartNode,
  reparentOrgChartNode,
  setOrgChartDirection,
  updateOrgChartNode,
} from '@shared/mermaid/orgchartOps';
import { measureOrgCard } from '../src/renderer/utils/orgchartLayout';

describe('OrgChart parser, serializer & AST ops', () => {
  const sample = `%% @orgchart
flowchart TD
  CEO["张明<br/>首席执行官"]
  Tech["李华<br/>技术副总裁"]
  Product["王芳<br/>产品副总裁"]
  CEO --> Tech
  CEO --> Product`;

  it('parses hierarchy, name/role pairs, direction, and custom styles', () => {
    const parsed = parseOrgChart(sample);
    expect(parsed.ok).toBe(true);
    const ast = parsed.ast!;
    expect(ast.direction).toBe('TD');
    expect(ast.root.id).toBe('CEO');
    expect(ast.root.name).toBe('张明');
    expect(ast.root.role).toBe('首席执行官');
    expect(ast.root.children.map((c) => c.id)).toEqual(['Tech', 'Product']);
    expect(countOrgChartNodes(ast.root)).toBe(3);
  });

  it('supports adding subordinate/peer, editing, styling, reparenting with cycle guard, promoting, reordering, and deleting', () => {
    let ast = parseOrgChart(sample).ast!;

    // Add subordinate under Tech
    const sub = addOrgChartChild(ast, 'Tech', '陈刚', '前端负责人');
    ast = sub.ast;
    expect(ast.root.children[0].children[0]).toMatchObject({ name: '陈刚', role: '前端负责人' });

    // Add peer next to 陈刚
    const peer = addOrgChartSibling(ast, sub.newNodeId, '周敏', '后端负责人');
    ast = peer.ast;
    expect(ast.root.children[0].children.map((c) => c.name)).toEqual(['陈刚', '周敏']);

    // Update name, role, style, and direction
    ast = updateOrgChartNode(ast, sub.newNodeId, {
      name: '陈刚',
      role: '大前端总监',
      style: { fill: '#dbeafe', stroke: '#2563eb', color: '#1e3a8a' },
    });
    ast = setOrgChartDirection(ast, 'LR');

    // Reparent 周敏 under Product
    ast = reparentOrgChartNode(ast, peer.newNodeId, 'Product');
    expect(ast.root.children[1].children[0].name).toBe('周敏');

    // Cycle guard: cannot reparent Tech under its own child
    const cycleAttempt = reparentOrgChartNode(ast, 'Tech', sub.newNodeId);
    expect(cycleAttempt.root.children).toHaveLength(2);

    // Promote 周敏 up to CEO level
    ast = promoteOrgChartNode(ast, peer.newNodeId);
    expect(ast.root.children.map((c) => c.name)).toEqual(['李华', '王芳', '周敏']);

    // Reorder 王芳 before 李华
    ast = moveOrgChartNodeOrder(ast, 'Product', 'prev');
    expect(ast.root.children.map((c) => c.id)).toEqual(['Product', 'Tech', peer.newNodeId]);

    // Round-trip serialize -> parse
    const code = serializeOrgChart(ast);
    expect(code).toContain('%% @orgchart');
    expect(code).toContain('flowchart LR');
    expect(code).toContain('style ');

    const reparsed = parseOrgChart(code);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.direction).toBe('LR');
    expect(countOrgChartNodes(reparsed.ast!.root)).toBe(5);
    expect(reparsed.ast!.root.children[1].children[0].role).toBe('大前端总监');
    expect(reparsed.ast!.root.children[1].children[0].style?.fill).toBe('#dbeafe');

    // Delete member
    const del = deleteOrgChartNode(reparsed.ast!, peer.newNodeId);
    expect(countOrgChartNodes(del.ast.root)).toBe(4);
  });
});

describe('OrgChart card sizing', () => {
  it('grows cards in full-text mode only when the name or role wraps', () => {
    const short = { id: 'A', name: '张明', role: '总监', children: [] };
    expect(measureOrgCard(short, 1, true)).toEqual(measureOrgCard(short, 1));

    const long = {
      id: 'B',
      name: '负责集团数字化转型与企业架构治理的首席信息官办公室',
      role: '统筹信息化规划、数据治理、网络安全与供应商管理等多项职能',
      children: [],
    };
    const compact = measureOrgCard(long, 1);
    const full = measureOrgCard(long, 1, true);
    expect(full.w).toBe(compact.w);
    expect(full.h).toBeGreaterThan(compact.h);
  });
});
