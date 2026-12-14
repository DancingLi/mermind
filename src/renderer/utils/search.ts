import type {
  DiagramDetection,
  FlowchartAST,
  GanttAST,
  MindmapAST,
  MindmapNode,
  NetworkAST,
  OrgChartAST,
  OrgChartNode,
  SequenceAST,
} from '@shared/types';
import { resolveGanttSchedule } from '@shared/mermaid/ganttOps';

export interface SearchMatch {
  /** Selection id of the matching node, as used by `setSelection` on its canvas */
  id: string;
  /** Collapsed ancestors that hide the match; expanding them makes it visible */
  ancestors: string[];
}

export interface SearchableDoc {
  detection: DiagramDetection;
  mindmapAst?: MindmapAST;
  flowchartAst?: FlowchartAST;
  ganttAst?: GanttAST;
  sequenceAst?: SequenceAST;
  orgchartAst?: OrgChartAST;
  networkAst?: NetworkAST;
}

function includesQuery(text: string | undefined, q: string): boolean {
  return Boolean(text && text.toLowerCase().includes(q));
}

/**
 * List the nodes of a diagram whose visible text contains `query` (case-insensitive),
 * in reading order. Matching mirrors the canvases' own search highlighting.
 */
export function findSearchMatches(doc: SearchableDoc, query: string): SearchMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: SearchMatch[] = [];

  switch (doc.detection.kind) {
    case 'mindmap': {
      const walk = (node: MindmapNode, ancestors: string[]) => {
        if (includesQuery(node.label, q)) matches.push({ id: node.uid, ancestors });
        for (const child of node.children) walk(child, [...ancestors, node.uid]);
      };
      if (doc.mindmapAst) walk(doc.mindmapAst.root, []);
      break;
    }
    case 'orgchart': {
      const walk = (node: OrgChartNode, ancestors: string[]) => {
        if (includesQuery(node.name, q) || includesQuery(node.role, q)) {
          matches.push({ id: node.id, ancestors });
        }
        for (const child of node.children) walk(child, [...ancestors, node.id]);
      };
      if (doc.orgchartAst) walk(doc.orgchartAst.root, []);
      break;
    }
    case 'flowchart':
      for (const node of doc.flowchartAst?.nodes ?? []) {
        if (includesQuery(node.label, q)) matches.push({ id: node.id, ancestors: [] });
      }
      break;
    case 'network':
      for (const node of doc.networkAst?.nodes ?? []) {
        if (includesQuery(node.label, q)) matches.push({ id: node.id, ancestors: [] });
      }
      break;
    case 'sequence': {
      const ast = doc.sequenceAst;
      if (!ast) break;
      for (const p of ast.participants) {
        if (includesQuery(p.alias || p.id, q) || includesQuery(p.id, q)) {
          matches.push({ id: p.uid, ancestors: [] });
        }
      }
      for (const item of ast.items) {
        if (item.type !== 'raw' && includesQuery(item.text, q)) {
          matches.push({ id: item.uid, ancestors: [] });
        }
      }
      break;
    }
    case 'gantt': {
      const ast = doc.ganttAst;
      if (!ast) break;
      // Same row order as the Gantt canvas: unsectioned tasks first, then each section with its tasks
      const schedule = resolveGanttSchedule(ast);
      const pushTask = (uid: string, label: string) => {
        if (schedule.byUid.has(uid) && includesQuery(label, q)) matches.push({ id: uid, ancestors: [] });
      };
      for (const task of ast.tasks) {
        if (!task.sectionId) pushTask(task.uid, task.label);
      }
      for (const section of ast.sections) {
        if (includesQuery(section.title, q)) matches.push({ id: section.uid, ancestors: [] });
        for (const task of ast.tasks) {
          if (task.sectionId === section.uid) pushTask(task.uid, task.label);
        }
      }
      break;
    }
    default:
      break;
  }

  return matches;
}

/** Step through matches cyclically; `current` of -1 means no match has been visited yet. */
export function stepMatchIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1;
  if (current < 0) return direction === 1 ? 0 : total - 1;
  return (current + direction + total) % total;
}
