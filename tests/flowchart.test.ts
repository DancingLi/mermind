import { describe, expect, it } from 'vitest';
import { parseFlowchart } from '@shared/mermaid/flowchartParser';
import { serializeFlowchart } from '@shared/mermaid/flowchartSerializer';
import {
  addFlowchartDownstreamNode,
  addFlowchartEdge,
  addFlowchartNode,
  addFlowchartSiblingNode,
  addFlowchartSubgraph,
  clearAllManualPositions,
  deleteFlowchartEdge,
  deleteFlowchartNode,
  setFlowchartDirection,
  setFlowchartNodeManualPosition,
  updateFlowchartEdge,
  updateFlowchartNode,
} from '@shared/mermaid/flowchartOps';
import {
  buildSmoothDagrePath,
  layoutFlowchart,
  measureFlowchartNode,
  shouldAutoFitFlowchart,
  splitLabelLines,
  type FlowchartRFEdgeData,
  type FlowchartRFNodeData,
} from '../src/renderer/utils/layout';
import { DIAGRAM_THEMES } from '../src/renderer/themes/themes';

describe('Flowchart parser, serializer & AST ops', () => {
  const sample = `flowchart TD
  Start([提交需求]) --> Check{是否通过}
  Check -->|通过| Dev[进入开发]
  Check -- 驳回 --> Revise(补充材料)
  Revise -.-> Start

  subgraph QAStage[测试阶段]
    Dev ==> Test[(自动化测试)]
    Test <--> Verify((验收))
  end

  style Start fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
  %% @pos Check:320,180`;

  it('parses direction, shapes, edges, subgraphs, styles, and %% @pos comments', () => {
    const res = parseFlowchart(sample);
    expect(res.ok).toBe(true);
    const ast = res.ast!;
    expect(ast.direction).toBe('TD');
    expect(ast.nodes).toHaveLength(6);
    expect(ast.edges).toHaveLength(6);
    expect(ast.subgraphs).toHaveLength(1);
    expect(ast.subgraphs[0]).toMatchObject({ id: 'QAStage', title: '测试阶段' });

    const start = ast.nodes.find((n) => n.id === 'Start')!;
    expect(start.shape).toBe('stadium');
    expect(start.style).toEqual({ fill: '#dbeafe', stroke: '#2563eb', color: '#1e3a8a' });

    const check = ast.nodes.find((n) => n.id === 'Check')!;
    expect(check.shape).toBe('diamond');
    expect(check.manualPosition).toEqual({ x: 320, y: 180 });

    const testNode = ast.nodes.find((n) => n.id === 'Test')!;
    expect(testNode.shape).toBe('cylinder');
    expect(testNode.subgraphId).toBe('QAStage');

    const reviseEdge = ast.edges.find((e) => e.source === 'Revise' && e.target === 'Start')!;
    expect(reviseEdge.edgeStyle).toBe('dotted-arrow');

    const rejectEdge = ast.edges.find((e) => e.source === 'Check' && e.target === 'Revise')!;
    expect(rejectEdge.label).toBe('驳回');
  });

  it('round-trips flowchart AST including subgraphs, styles, and %% @pos', () => {
    const ast = parseFlowchart(sample).ast!;
    const code = serializeFlowchart(ast);
    expect(code).toContain('%% @pos Check:320,180');
    expect(code).toContain('style Start fill:#dbeafe,stroke:#2563eb,color:#1e3a8a');
    expect(code).toContain('subgraph QAStage[测试阶段]');

    const reparsed = parseFlowchart(code);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.nodes).toHaveLength(6);
    expect(reparsed.ast!.edges).toHaveLength(6);
    expect(reparsed.ast!.nodes.find((n) => n.id === 'Check')!.manualPosition).toEqual({
      x: 320,
      y: 180,
    });
  });

  it('supports Tab downstream, Enter sibling, manual positioning, auto-tidy clear, and subgraph creation', () => {
    let ast = parseFlowchart('flowchart LR\n  A[Start] --> B[Step 1]').ast!;

    // Tab on B -> adds downstream connected node C
    const tabRes = addFlowchartDownstreamNode(ast, 'B', 'Step 2');
    ast = tabRes.ast;
    expect(ast.nodes).toHaveLength(3);
    expect(ast.edges.some((e) => e.source === 'B' && e.target === tabRes.newNodeId)).toBe(true);

    // Enter on B -> adds sibling connected from A
    const enterRes = addFlowchartSiblingNode(ast, 'B', 'Step 1B');
    ast = enterRes.ast;
    expect(ast.edges.some((e) => e.source === 'A' && e.target === enterRes.newNodeId)).toBe(true);

    // Manual drag position persists as %% @pos, then Auto-Tidy clears all %% @pos comments
    ast = setFlowchartNodeManualPosition(ast, 'B', { x: 412.6, y: 98.2 });
    const withPos = serializeFlowchart(ast);
    expect(withPos).toContain('%% @pos B:413,98');

    ast = clearAllManualPositions(ast);
    const cleaned = serializeFlowchart(ast);
    expect(cleaned).not.toContain('%% @pos');

    // Direction, node style, edge update, subgraph, delete
    ast = setFlowchartDirection(ast, 'TD');
    ast = updateFlowchartNode(ast, 'A', {
      shape: 'stadium',
      style: { fill: '#fef3c7', stroke: '#d97706', color: '#92400e' },
    });
    const edgeId = ast.edges[0].id;
    ast = updateFlowchartEdge(ast, edgeId, { label: '开始', edgeStyle: 'thick-arrow', color: '#dc2626' });
    const sgRes = addFlowchartSubgraph(ast, '主流程', ['B', tabRes.newNodeId]);
    ast = sgRes.ast;

    const addedNode = addFlowchartNode(ast, { label: '独立节点', shape: 'hexagon' });
    ast = addFlowchartEdge(addedNode.ast, tabRes.newNodeId, addedNode.newNodeId, 'dotted-arrow', '异步').ast;

    const finalCode = serializeFlowchart(ast);
    const reparsed = parseFlowchart(finalCode);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.direction).toBe('TD');
    expect(reparsed.ast!.subgraphs).toHaveLength(1);
    const abEdge = reparsed.ast!.edges.find((e) => e.source === 'A' && e.target === 'B');
    expect(abEdge?.color).toBe('#dc2626');
    expect(abEdge?.label).toBe('开始');

    // Delete edge & node
    const afterDelEdge = deleteFlowchartEdge(reparsed.ast!, reparsed.ast!.edges[0].id);
    expect(afterDelEdge.edges).toHaveLength(reparsed.ast!.edges.length - 1);
    const afterDelNode = deleteFlowchartNode(afterDelEdge, 'A');
    expect(afterDelNode.nodes.find((n) => n.id === 'A')).toBeUndefined();
  });

  it('handles chained edges and ampersand fan-out', () => {
    const res = parseFlowchart('flowchart LR\n  A & B --> C --> D');
    expect(res.ok).toBe(true);
    expect(res.ast!.nodes.map((n) => n.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(res.ast!.edges).toHaveLength(3);
  });

  it('reports syntax errors cleanly on unclosed subgraph', () => {
    const res = parseFlowchart('flowchart TD\n  subgraph G1[Group]\n    A --> B');
    expect(res.ok).toBe(false);
    expect(res.error?.message).toContain('Unclosed subgraph');
  });

  it('splits <br/> labels, scales node height dynamically, routes cross-rank edges around obstacles, and reserves label clearance', () => {
    expect(splitLabelLines('desktop.py<br/>main()')).toEqual(['desktop.py', 'main()']);
    expect(splitLabelLines('line1<BR>line2<br />line3')).toEqual(['line1', 'line2', 'line3']);

    const singleLine = measureFlowchartNode({
      id: 'HK',
      label: 'hotkey.py',
      shape: 'rect',
      classes: [],
      explicitlyDeclared: true,
    });
    const twoLine = measureFlowchartNode({
      id: 'D',
      label: 'desktop.py<br/>main()',
      shape: 'rect',
      classes: [],
      explicitlyDeclared: true,
    });
    expect(twoLine.h).toBeGreaterThan(singleLine.h);

    const pasted = `flowchart LR
  D["desktop.py<br/>main()"] -->|starts in a thread| S["server.py<br/>FastAPI create_app()"]
  D -->|opens| W["pywebview window<br/>React front end"]
  W -->|"HTTP + SSE"| S
  HK["hotkey.py"] -->|"Right Alt + /"| S
  S --> R["recorder.py<br/>MeetingRecorder"]
  S --> DB[("database.py<br/>SQLite")]
  S --> J["TranscriptionJobManager<br/>queue + worker thread"]
  J --> ASR["asr_engine.py<br/>run_transcription_pipeline()"]
  ASR --> CP["chunk_planner.py<br/>ffmpeg + split at pauses"]
  ASR --> GPU["Qwen3-ASR + ForcedAligner<br/>GPU"]
  ASR --> DIA["diarizer.py<br/>speaker labels, CPU"]
  S --> SUM["summarizer.py"]
  SUM --> LLM["llm_hub.py"]
  LLM -->|HTTPS| P(("AI provider"))
  S --> U["updater.py"]`;

    const parsed = parseFlowchart(pasted);
    expect(parsed.ok).toBe(true);
    const ast = parsed.ast!;
    const { nodes, edges } = layoutFlowchart(ast, DIAGRAM_THEMES['clean-light'], '');

    const nodeBoxes = new Map(
      nodes.map((n) => [
        n.id,
        {
          x: n.position.x,
          y: n.position.y,
          w: n.width ?? 140,
          h: n.height ?? 46,
        },
      ]),
    );

    // 1. Cross-rank edge D -> S must route around W, and its label must NOT overlap W
    const dsEdge = edges.find((e) => e.source === 'D' && e.target === 'S')!;
    const dsData = dsEdge.data as FlowchartRFEdgeData;
    expect(dsEdge.type).toBe('flowchartEdge');
    expect(dsData.routedPoints?.length).toBeGreaterThanOrEqual(3);
    expect(buildSmoothDagrePath(dsData.routedPoints!)).toContain('Q ');
    expect(dsData.labelPoint).toBeDefined();

    const wBox = nodeBoxes.get('W')!;
    const dsLabel = dsData.labelPoint!;
    const overlapsW =
      dsLabel.x >= wBox.x &&
      dsLabel.x <= wBox.x + wBox.w &&
      dsLabel.y >= wBox.y &&
      dsLabel.y <= wBox.y + wBox.h;
    expect(overlapsW).toBe(false);

    // 2. W -> S ("HTTP + SSE") gap must comfortably exceed label width so label doesn't touch W or S
    const sBox = nodeBoxes.get('S')!;
    expect(sBox.x - (wBox.x + wBox.w)).toBeGreaterThanOrEqual(140);

    // 3. Every labeled edge's labelPoint must stay outside every node box
    for (const e of edges) {
      const d = e.data as FlowchartRFEdgeData;
      if (!d.edge.label) continue;
      expect(d.labelPoint).toBeDefined();
      for (const [nid, box] of nodeBoxes) {
        const inside =
          d.labelPoint!.x > box.x &&
          d.labelPoint!.x < box.x + box.w &&
          d.labelPoint!.y > box.y &&
          d.labelPoint!.y < box.y + box.h;
        expect(inside, `Edge label "${d.edge.label}" overlapped node ${nid}`).toBe(false);
      }
    }

    // 4. Pinning a node disables Dagre routedPoints for its incident edges so smoothstep follows manual pos
    const pinnedAst = setFlowchartNodeManualPosition(ast, 'D', { x: 10, y: 10 });
    const pinnedLayout = layoutFlowchart(pinnedAst, DIAGRAM_THEMES['clean-light'], '');
    const pinnedDsData = pinnedLayout.edges.find((e) => e.source === 'D' && e.target === 'S')!
      .data as FlowchartRFEdgeData;
    expect(pinnedDsData.routedPoints).toBeUndefined();
  });

  it('auto-fits on direction change or bulk paste, but stays steady during minor incremental edits', () => {
    const small = { direction: 'TD' as const, nodeIds: new Set(['Start', 'Step1']) };
    // Minor rename / style edit: no refit
    expect(shouldAutoFitFlowchart(small, { direction: 'TD', nodeIds: new Set(['Start', 'Step1']) })).toBe(
      false,
    );
    // Tab adds 1 downstream node: no refit
    expect(
      shouldAutoFitFlowchart(small, { direction: 'TD', nodeIds: new Set(['Start', 'Step1', 'N3']) }),
    ).toBe(false);
    // Direction change TD -> LR: refit!
    expect(shouldAutoFitFlowchart(small, { direction: 'LR', nodeIds: new Set(['Start', 'Step1']) })).toBe(
      true,
    );
    // External paste replacing nodes completely (even same direction): refit!
    expect(
      shouldAutoFitFlowchart(small, { direction: 'TD', nodeIds: new Set(['D', 'S', 'W']) }),
    ).toBe(true);
    // Bulk paste adding 3+ new nodes at once: refit!
    expect(
      shouldAutoFitFlowchart(small, {
        direction: 'TD',
        nodeIds: new Set(['Start', 'Step1', 'A', 'B', 'C']),
      }),
    ).toBe(true);
  });

  it('supports compact (2-line) vs full-text sizing across rect, circle, and diamond shapes', () => {
    const theme = DIAGRAM_THEMES['clean-light'];

    for (const shape of ['rect', 'circle', 'diamond'] as const) {
      const shortNode = { id: 'S', label: '开始', shape, classes: [], explicitlyDeclared: true };
      expect(measureFlowchartNode(shortNode, true)).toEqual(measureFlowchartNode(shortNode, false));
    }

    const fourLineRect = {
      id: 'R1',
      label: 'Line 1<br/>Line 2<br/>Line 3<br/>Line 4',
      shape: 'rect' as const,
      classes: [],
      explicitlyDeclared: true,
    };
    const compactFourLine = measureFlowchartNode(fourLineRect, false);
    const fullFourLine = measureFlowchartNode(fourLineRect, true);
    expect(compactFourLine.h).toBe(62);
    expect(fullFourLine.h).toBeGreaterThan(compactFourLine.h);

    const longUnbrokenRect = {
      id: 'R2',
      label: "1. Pause 'PRECOG_ARIBA_OPERATIONAL_PROCUREMENT' extra notes for wrapping test",
      shape: 'rect' as const,
      classes: [],
      explicitlyDeclared: true,
    };
    const compactUnbroken = measureFlowchartNode(longUnbrokenRect, false);
    const fullUnbroken = measureFlowchartNode(longUnbrokenRect, true);
    expect(compactUnbroken.h).toBe(62);
    expect(fullUnbroken.h).toBeGreaterThan(compactUnbroken.h);

    const longCircle = {
      id: 'C1',
      label: '这是一段很长的圆形节点说明文字用于测试完整显示模式下是否可以突破一百六十八像素限制并完整展示全部内容',
      shape: 'circle' as const,
      classes: [],
      explicitlyDeclared: true,
    };
    const compactCircle = measureFlowchartNode(longCircle, false);
    const fullCircle = measureFlowchartNode(longCircle, true);
    expect(compactCircle.w).toBe(compactCircle.h);
    expect(compactCircle.w).toBeLessThanOrEqual(168);
    expect(fullCircle.w).toBe(fullCircle.h);
    expect(fullCircle.w).toBeGreaterThan(168);
    expect(fullCircle.textBoxW).toBeGreaterThan(0);

    const longDiamond = {
      id: 'D1',
      label: '这是一个包含很多判定条件的超长菱形节点文字，用来验证完整显示模式下菱形框会按内接矩形等比放大',
      shape: 'diamond' as const,
      classes: [],
      explicitlyDeclared: true,
    };
    const compactDiamond = measureFlowchartNode(longDiamond, false);
    const fullDiamond = measureFlowchartNode(longDiamond, true);
    expect(compactDiamond.h).toBeLessThanOrEqual(156);
    expect(fullDiamond.h).toBeGreaterThan(compactDiamond.h);
    expect(fullDiamond.w).toBeGreaterThan(compactDiamond.w);
    expect(fullDiamond.textBoxW).toBeGreaterThan(0);

    const ast = parseFlowchart(
      `flowchart TD\n  A["1. Pause 'PRECOG_ARIBA_OPERATIONAL_PROCUREMENT' extra notes for wrapping test"] --> B[Next Step]`,
    ).ast!;
    const compactLayout = layoutFlowchart(ast, theme, '', false);
    const fullLayout = layoutFlowchart(ast, theme, '', true);
    const compactA = compactLayout.nodes.find((n) => n.id === 'A')!;
    const fullA = fullLayout.nodes.find((n) => n.id === 'A')!;
    const compactB = compactLayout.nodes.find((n) => n.id === 'B')!;
    const fullB = fullLayout.nodes.find((n) => n.id === 'B')!;
    expect((compactA.data as FlowchartRFNodeData).fullText).toBe(false);
    expect((fullA.data as FlowchartRFNodeData).fullText).toBe(true);
    expect(fullB.position.y).toBeGreaterThan(compactB.position.y);
    expect(fullB.position.y).toBeGreaterThanOrEqual(fullA.position.y + fullA.height!);
  });
});
