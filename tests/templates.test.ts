import { describe, expect, it } from 'vitest';
import { DIAGRAM_TEMPLATES, getTemplateById } from '../src/shared/mermaid/templates';
import { detectDiagramKind } from '../src/shared/mermaid/detect';
import { parseMindmap } from '../src/shared/mermaid/mindmapParser';
import { parseFlowchart } from '../src/shared/mermaid/flowchartParser';
import { parseGantt } from '../src/shared/mermaid/ganttParser';
import { parseSequence } from '../src/shared/mermaid/sequenceParser';
import { parseOrgChart } from '../src/shared/mermaid/orgchartParser';
import { parseNetwork } from '../src/shared/mermaid/networkParser';

describe('DIAGRAM_TEMPLATES', () => {
  it('includes blank templates for mindmap, flowchart, gantt, sequence, orgchart, and network', () => {
    const ids = DIAGRAM_TEMPLATES.map((t) => t.id);
    expect(ids).toContain('mindmap-blank');
    expect(ids).toContain('flowchart-blank');
    expect(ids).toContain('gantt-blank');
    expect(ids).toContain('sequence-blank');
    expect(ids).toContain('orgchart-blank');
    expect(ids).toContain('network-blank');

    expect(getTemplateById('flowchart-blank').kind).toBe('flowchart');
    expect(getTemplateById('gantt-blank').kind).toBe('gantt');
    expect(getTemplateById('sequence-blank').kind).toBe('sequence');
    expect(getTemplateById('orgchart-blank').kind).toBe('orgchart');
    expect(getTemplateById('network-blank').kind).toBe('network');
  });

  it('starts the blank network graph with oval nodes, matching newly created ones', () => {
    for (const lang of ['zh', 'en'] as const) {
      const ast = parseNetwork(getTemplateById('network-blank').code[lang]).ast!;
      expect(ast.nodes.map((n) => n.shape)).toEqual(['oval', 'oval', 'oval', 'oval']);
    }
  });

  it('every template detects and parses cleanly in both zh and en', () => {
    for (const tpl of DIAGRAM_TEMPLATES) {
      for (const lang of ['zh', 'en'] as const) {
        const code = tpl.code[lang];
        const detected = detectDiagramKind(code);
        expect(detected.kind).toBe(tpl.kind);

        if (tpl.kind === 'mindmap') {
          const parsed = parseMindmap(code);
          expect(parsed.ok).toBe(true);
        } else if (tpl.kind === 'flowchart') {
          const parsed = parseFlowchart(code);
          expect(parsed.ok).toBe(true);
          expect(parsed.ast?.nodes.length).toBeGreaterThanOrEqual(2);
        } else if (tpl.kind === 'gantt') {
          const parsed = parseGantt(code);
          expect(parsed.ok).toBe(true);
          expect(parsed.ast?.tasks.length).toBeGreaterThanOrEqual(2);
        } else if (tpl.kind === 'sequence') {
          const parsed = parseSequence(code);
          expect(parsed.ok).toBe(true);
          expect(parsed.ast?.participants.length).toBeGreaterThanOrEqual(2);
        } else if (tpl.kind === 'orgchart') {
          const parsed = parseOrgChart(code);
          expect(parsed.ok).toBe(true);
          expect(parsed.ast?.root.children.length).toBeGreaterThanOrEqual(2);
        } else if (tpl.kind === 'network') {
          const parsed = parseNetwork(code);
          expect(parsed.ok).toBe(true);
          expect(parsed.ast?.nodes.length).toBeGreaterThanOrEqual(4);
          expect(parsed.ast?.edges.length).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });
});
