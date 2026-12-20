import { parseMindmap } from './mermaid/mindmapParser';
import { serializeMindmap } from './mermaid/mindmapSerializer';
import type { MindmapNode } from './types';

export const scopes = {
  full: 'Gesamtes Diagramm', branch: 'Ausgewählter Zweig', path: 'Zweig mit Pfad zur Wurzel',
  changes: 'Änderungen seit dem letzten Senden', expand: 'Zweig erweitern lassen',
} as const;
export type Scope = keyof typeof scopes;
export type Plan = { text: string; anchor?: string; error?: never } | { error: string; text?: never; anchor?: never };

export function pathTo(node: MindmapNode, uid: string): MindmapNode[] {
  if (uid === node.uid) return [node];
  for (const child of node.children) {
    const path = pathTo(child, uid);
    if (path.length) return [node, ...path];
  }
  return [];
}

// Line numbers disambiguate repeated labels. Bound the comparison table
// when a large diagram is replaced.
export function changeText(before: string, after: string): string {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  let i = 0, j = 0, m = a.length, n = b.length;
  while (i < m && i < n && a[i] === b[i]) i++;
  j = i;
  while (m > i && n > j && a[m - 1] === b[n - 1]) { m--; n--; }
  const width = n - j + 1, offset = i;
  const size = (m - i + 1) * width;
  const table = size <= 1_000_000 ? new Uint32Array(size) : undefined;
  const at = (x: number, y: number) => (x - offset) * width + y - offset;
  if (table) {
    for (let x = m - 1; x >= i; x--) for (let y = n - 1; y >= j; y--) {
      table[at(x, y)] = a[x] === b[y] ? 1 + table[at(x + 1, y + 1)] : Math.max(table[at(x + 1, y)], table[at(x, y + 1)]);
    }
  }
  const lines = [];
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) { i++; j++; }
    else if (i < m && (!table || j === n || table[at(i + 1, j)] >= table[at(i, j + 1)])) lines.push(`- ${i + 1} | ${a[i++]}`);
    else lines.push(`+ ${j + 1} | ${b[j++]}`);
  }
  return lines.join('\n');
}

export function planSend(code: string, scope: Scope, selection?: string, baseline?: string, lang = 'zh'): Plan {
  if (scope === 'full') return { text: code, anchor: selection };
  if (scope === 'changes') {
    if (baseline === undefined) return { error: 'Für diese Sitzung fehlt eine frühere Sendung.' };
    const text = changeText(baseline, code);
    return text ? { text, anchor: selection } : { error: 'Seit der letzten Sendung hat sich nichts geändert.' };
  }
  const result = parseMindmap(code);
  if (!result.ok || !result.ast || result.ast.warnings.length) return { error: 'Bitte zuerst die Mindmap überprüfen.' };
  const path = pathTo(result.ast.root, selection ?? '');
  const node = path.at(-1);
  if (!node) return { error: 'Bitte zuerst einen Knoten in der Mindmap auswählen.' };
  let root = node;
  if (scope === 'path') {
    for (const ancestor of path.slice(0, -1).reverse()) root = { ...ancestor, children: [root] };
  }
  const diagram = serializeMindmap({ ...result.ast, root, leadingLines: [], trailingLines: [] });
  const expand = lang === 'zh' ? '请为以下分支补充子节点，仅返回以原分支为根的 Mermaid mindmap，保留原有节点和语言。'
    : 'Expand this branch with new children. Return only a Mermaid mindmap with the same root, existing nodes and language.';
  return { text: scope === 'expand' ? `${expand}\n\n${diagram}` : diagram, anchor: selection };
}

export interface Suggestion { label: string; children: Suggestion[] }
export type MergeMode = 'children' | 'branch' | 'text';
export interface Addition { id: number; label: string; depth: number; parent?: number; existing?: string }

// Imported labels are data only. Never splice a returned directive, HTML,
// raw Mermaid identifier, class, icon or stylesheet into the user's source.
function labelOf(text: string): string {
  return text.trim().replace(/[\r\n\t]+/g, ' ').replace(/</g, '‹').replace(/>/g, '›')
    .replace(/"/g, '”').replace(/\[/g, '［').replace(/\]/g, '］').replace(/%%/g, '％％');
}

export function suggestions(reply: string): Suggestion[] {
  const body = reply.trim().replace(/\r\n/g, '\n');
  if (body.split('\n', 2001).length > 2000) return [];
  const diagram = body.match(/```(?:mermaid)?\s*\n([\s\S]*?)```/i)?.[1] ?? body;
  if (/^\s*mindmap\s*$/im.test(diagram)) {
    const result = parseMindmap(diagram);
    if (!result.ok || !result.ast || result.ast.warnings.length > 0) return [];
    const clean = (node: MindmapNode): Suggestion => ({ label: labelOf(node.label), children: node.children.map(clean) });
    return [clean(result.ast.root)];
  }
  const roots: Suggestion[] = [];
  const stack: { depth: number; item: Suggestion }[] = [];
  const listed = /^\s*(?:[-*+] |\d+[.)] |#{1,6} )/m.test(body);
  for (const line of body.split('\n')) {
    const m = line.match(/^(\s*)([-*+]|\d+[.)]|#{1,6})\s+(.+)$/);
    if (listed && !m) continue;
    const label = labelOf((m?.[3] ?? line).replace(/^\*\*(.+)\*\*$/, '$1'));
    if (!label || /^```/.test(label)) continue;
    const depth = m?.[2].startsWith('#') ? m[2].length - 7 : (m?.[1] ?? '').replace(/\t/g, '  ').length;
    while (stack.length && stack.at(-1)!.depth >= depth) stack.pop();
    const item = { label, children: [] };
    (stack.at(-1)?.item.children ?? roots).push(item);
    stack.push({ depth, item });
  }
  return roots;
}

export function compareReply(target: MindmapNode, reply: string, mode: MergeMode): Addition[] {
  if (!reply.trim()) return [];
  let roots = mode === 'text' ? [{ label: labelOf(reply), children: [] }] : suggestions(reply);
  if (!roots.length) return [];
  if (mode === 'children' && roots.length === 1 && roots[0].label === target.label) roots = roots[0].children;
  if (mode === 'branch') roots = [{ label: 'DSH · Antwort', children: roots }];
  const rows: Addition[] = [];
  function visit(items: Suggestion[], current: MindmapNode | undefined, depth: number, parent?: number) {
    for (const item of items) {
      const matches = current?.children.filter(child => child.label === item.label);
      const match = matches?.length === 1 && mode === 'children' ? matches[0] : undefined;
      const id = rows.length;
      rows.push({ id, label: item.label, parent, depth, existing: match?.uid });
      visit(item.children, match, depth + 1, id);
    }
  }
  visit(roots, target, 0);
  return rows;
}

/** Append only the selected nodes. Copy existing source, including comments,
 * untouched and reparse to check every new parent before offering the edit. */
export function buildMerge(code: string, anchor: string, rows: Addition[], selected: Set<number>) {
  const parsed = parseMindmap(code);
  if (!parsed.ok || !parsed.ast || parsed.ast.warnings.length) return null;
  const root = parsed.ast.root;
  const target = pathTo(root, anchor).at(-1);
  if (!target) return null;
  const lines = code.split(/\r?\n/);
  const newline = code.includes('\r\n') ? '\r\n' : '\n';
  const byId = new Map<string, MindmapNode>();
  const flat = (node: MindmapNode) => { byId.set(node.uid, node); node.children.forEach(flat); };
  flat(root);
  const current = new Map<number, { node: MindmapNode; depth: number }>();
  const additions = new Map<number, string[]>();
  const newChildren = new Map<string, Suggestion[]>();
  const inserted = new Map<number, Suggestion>();
  for (const row of rows) {
    const parent = row.parent === undefined ? { node: target, depth: 0 } : current.get(row.parent);
    if (!parent) continue;
    if (row.existing) {
      const node = byId.get(row.existing);
      if (!node) return null;
      current.set(row.id, { node, depth: 0 });
      continue;
    }
    if (!selected.has(row.id)) continue;
    const { node, depth } = parent;
    if (!node.lineNumber || !row.label) return null;
    // Use the target's actual first-child indentation. Two spaces would move
    // existing children beneath a suggestion in a four-space document.
    const childLine = node.children[0]?.lineNumber;
    const at = childLine ? childLine - 1 : (() => {
      let position = node.lineNumber!;
      while (position < lines.length && /^(?:\s*$|\s*(?:::|%%|classDef\s))/.test(lines[position])) position++;
      while (position > node.lineNumber! && !lines[position - 1].trim()) position--;
      return position;
    })();
    const indent = childLine ? lines[at].match(/^\s*/)![0] : lines[node.lineNumber - 1].match(/^\s*/)![0] + '  ';
    const batch = additions.get(at) ?? [];
    const item = { label: labelOf(row.label), children: [] };
    batch.push(`${indent}${'  '.repeat(depth)}["${item.label}"]`);
    additions.set(at, batch);
    current.set(row.id, { node, depth: depth + 1 });
    const addedParent = row.parent === undefined ? undefined : inserted.get(row.parent);
    if (addedParent) addedParent.children.push(item);
    else {
      const children = newChildren.get(node.uid) ?? [];
      children.push(item);
      newChildren.set(node.uid, children);
    }
    inserted.set(row.id, item);
  }
  if (!inserted.size) return null;
  for (const [at, batch] of [...additions].sort(([a], [b]) => b - a)) lines.splice(at, 0, ...batch);
  const next = lines.join(newline);
  const checked = parseMindmap(next);
  if (!checked.ok || !checked.ast || checked.ast.warnings.length) return null;
  const uidMap = new Map<string, string>();
  function matches(before: MindmapNode | Suggestion, after: MindmapNode): boolean {
    if (before.label !== after.label) return false;
    const children: (MindmapNode | Suggestion)[] = [...before.children];
    if ('uid' in before) {
      if (before.icon !== after.icon || before.shape !== after.shape || before.rawId !== after.rawId ||
          JSON.stringify(before.classes) !== JSON.stringify(after.classes)) return false;
      uidMap.set(before.uid, after.uid);
      children.unshift(...(newChildren.get(before.uid) ?? []));
    }
    return children.length === after.children.length && children.every((node, i) => matches(node, after.children[i]));
  }
  return matches(root, checked.ast.root) ? { code: next, uidMap } : null;
}

export function mergeReply(code: string, anchor: string, rows: Addition[], selected: Set<number>): string | null {
  return buildMerge(code, anchor, rows, selected)?.code ?? null;
}
