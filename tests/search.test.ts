import { describe, expect, it } from 'vitest';
import { detectDiagramKind } from '@shared/mermaid/detect';
import { parseMindmap } from '@shared/mermaid/mindmapParser';
import { parseFlowchart } from '@shared/mermaid/flowchartParser';
import { parseNetwork } from '@shared/mermaid/networkParser';
import { parseOrgChart } from '@shared/mermaid/orgchartParser';
import { parseSequence } from '@shared/mermaid/sequenceParser';
import { parseGantt } from '@shared/mermaid/ganttParser';
import { findSearchMatches, stepMatchIndex } from '../src/renderer/utils/search';

describe('canvas keyword search', () => {
  it('finds mindmap nodes case-insensitively in pre-order and reports their ancestors', () => {
    const code = `mindmap
  root((Plan))
    Alpha
      alpha child
    Beta
      Gamma ALPHA`;
    const ast = parseMindmap(code).ast!;
    const matches = findSearchMatches({ detection: detectDiagramKind(code), mindmapAst: ast }, '  alpha ');
    expect(matches.map((m) => m.id)).toHaveLength(3);

    const labels = matches.map((m) => {
      const find = (n: typeof ast.root): string | undefined =>
        n.uid === m.id ? n.label : n.children.map(find).find(Boolean);
      return find(ast.root);
    });
    expect(labels).toEqual(['Alpha', 'alpha child', 'Gamma ALPHA']);
    // "alpha child" sits under root > Alpha
    expect(matches[1].ancestors).toEqual([ast.root.uid, ast.root.children[0].uid]);
  });

  it('returns no matches for a blank query', () => {
    const code = 'flowchart TD\n  A[Start] --> B[End]';
    const doc = { detection: detectDiagramKind(code), flowchartAst: parseFlowchart(code).ast! };
    expect(findSearchMatches(doc, '   ')).toEqual([]);
    expect(findSearchMatches(doc, 'end').map((m) => m.id)).toEqual(['B']);
  });

  it('matches network labels, org chart names and roles', () => {
    const net = '%% @network\ngraph TD\n  A((Core Idea))\n  B((Other))\n  A --- B';
    expect(
      findSearchMatches({ detection: detectDiagramKind(net), networkAst: parseNetwork(net).ast! }, 'idea').map(
        (m) => m.id,
      ),
    ).toEqual(['A']);

    const org = '%% @orgchart\nflowchart TD\n  CEO["Boss<br/>Lead"]\n  Dev["Dev Team<br/>Engineering lead"]\n  CEO --> Dev';
    const orgAst = parseOrgChart(org).ast!;
    const orgMatches = findSearchMatches({ detection: detectDiagramKind(org), orgchartAst: orgAst }, 'lead');
    expect(orgMatches.map((m) => m.id)).toEqual(['CEO', 'Dev']);
    expect(orgMatches[1].ancestors).toEqual(['CEO']);
  });

  it('matches sequence participants, messages and notes but not raw directives', () => {
    const code = `sequenceDiagram
  participant A as Order Service
  participant B as Billing
  loop order retry
  A->>B: create order
  end
  Note over A: order note`;
    const ast = parseSequence(code).ast!;
    const matches = findSearchMatches({ detection: detectDiagramKind(code), sequenceAst: ast }, 'order');
    const message = ast.items.find((i) => i.type === 'message')!;
    const note = ast.items.find((i) => i.type === 'note')!;
    expect(matches.map((m) => m.id)).toEqual([ast.participants[0].uid, message.uid, note.uid]);
  });

  it('matches gantt sections and tasks in canvas row order', () => {
    const code = `gantt
  dateFormat YYYY-MM-DD
  Loose task :l1, 2026-01-01, 2d
  section Design phase
    Design review :a1, 2026-01-02, 3d
  section Build
    Build design system :b1, after a1, 4d`;
    const ast = parseGantt(code).ast!;
    const matches = findSearchMatches({ detection: detectDiagramKind(code), ganttAst: ast }, 'design');
    const uidOf = (label: string) => ast.tasks.find((t) => t.label === label)!.uid;
    expect(matches.map((m) => m.id)).toEqual([
      ast.sections[0].uid,
      uidOf('Design review'),
      uidOf('Build design system'),
    ]);
  });

  it('steps through matches cyclically in both directions', () => {
    expect(stepMatchIndex(-1, 3, 1)).toBe(0);
    expect(stepMatchIndex(-1, 3, -1)).toBe(2);
    expect(stepMatchIndex(2, 3, 1)).toBe(0);
    expect(stepMatchIndex(0, 3, -1)).toBe(2);
    expect(stepMatchIndex(0, 0, 1)).toBe(-1);
  });
});
