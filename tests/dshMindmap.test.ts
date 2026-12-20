import { describe, expect, it } from 'vitest';
import { buildMerge, changeText, compareReply, mergeReply, pathTo, planSend, suggestions } from '../src/shared/dshMindmap';
import { parseMindmap } from '../src/shared/mermaid/mindmapParser';
import { parseBridgeInfo } from '../src/shared/dshBridge';

const code = '%% internal\nmindmap\n  Plan\n    A\n      Same\n        One\n    B\n      Same\n        Two\n';
function rootOf(text: string) {
  const result = parseMindmap(text);
  if (!result.ok || !result.ast) throw new Error('invalid test input');
  return result.ast.root;
}
const root = rootOf(code);
const target = root.children[1].children[0];

describe('send scope', () => {
  it('keeps full source unchanged', () => {
    expect(planSend(code, 'full').text).toBe(code);
    expect(planSend('flowchart TD\n A-->B', 'full').text).toContain('A-->B');
  });
  it('uses the selected UID, including its descendants but no siblings or comments', () => {
    const text = planSend(code, 'branch', target.uid).text!;
    expect(text.trim()).toBe('mindmap\n  Same\n    Two');
    expect(text).not.toMatch(/One|internal/);
    expect(pathTo(root, target.uid).map(n => n.label)).toEqual(['Plan', 'B', 'Same']);
  });
  it('retains the branch below the ancestor path', () => {
    const text = planSend(code, 'path', target.uid).text!;
    expect(text.trim()).toBe('mindmap\n  Plan\n    B\n      Same\n        Two');
    expect(text).not.toContain('One');
  });
  it('expands only the selected branch', () => {
    const text = planSend(code, 'expand', target.uid, undefined, 'en').text!;
    expect(text).toContain('Expand this branch');
    expect(text).toContain('Two');
    expect(text).not.toContain('One');
  });
  it('blocks missing selections, invalid and ambiguous diagrams', () => {
    expect(planSend(code, 'branch').error).toBeTruthy();
    expect(planSend('bad input', 'branch', 'mm_1').text).toBeUndefined();
    expect(planSend('mindmap\n a\n b', 'path', 'mm_1').text).toBeUndefined();
  });
  it('reports only changes, including deletions, preserving whitespace', () => {
    expect(planSend(code, 'changes').error).toBeTruthy();
    expect(planSend(code, 'changes', undefined, code).error).toBeTruthy();
    expect(changeText('x\na\nb\nc\ny', 'x\n  a\nb\ny')).toBe('- 2 | a\n+ 2 |   a\n- 4 | c');
    expect(changeText('x\ny', 'x\ny\nz')).toBe('+ 3 | z');
    expect(changeText('x\r\ny', 'x\ny')).toBe('');
  });
});

describe('review before applying a reply', () => {
  it('selects children and ignores unchecked subtrees while preserving original comments', () => {
    const rows = compareReply(target, '- Red\n  - Red 1\n  - Red 2\n- Blue\n  - Blue 1', 'children');
    const next = mergeReply(code, target.uid, rows, new Set([0, 1, 4]))!;
    expect(next.startsWith('%% internal\n')).toBe(true);
    expect(next).not.toMatch(/Blue|Red 2/);
    const node = rootOf(next).children[1].children[0];
    expect(node.children.map(c => c.label)).toEqual(['Red', 'Two']);
    expect(node.children[0].children[0].label).toBe('Red 1');
    expect(mergeReply(code, target.uid, rows, new Set())).toBeNull();
  });
  it('merges existing nodes without duplicating them and adds nested suggestions', () => {
    const rows = compareReply(target, '```mermaid\nmindmap\n  Same\n    Two\n      Added\n    Other\n```', 'children');
    expect(rows[0].existing).toBe(target.children[0].uid);
    const next = mergeReply(code, target.uid, rows, new Set([1, 2]))!;
    const node = rootOf(next).children[1].children[0];
    expect(node.children.map(c => c.label)).toEqual(['Other', 'Two']);
    expect(node.children[1].children[0].label).toBe('Added');
  });
  it('creates a separate branch or inserts plain text', () => {
    expect(compareReply(target, 'Text', 'branch').map(r => r.depth)).toEqual([0, 1]);
    expect(compareReply(target, 'Line 1\nLine 2', 'text')[0].label).toBe('Line 1 Line 2');
    expect(suggestions('# Section\n- Test\n  - Subtest')[0].children[0].children[0].label).toBe('Subtest');
  });
  it('does not execute returned directives or import styles or raw HTML', () => {
    const rows = compareReply(root, '- <img src=x>\n- %%{init: bad}%%\n- ::icon(x)', 'children');
    const next = mergeReply(code, root.uid, rows, new Set([0, 1, 2]))!;
    expect(next).not.toMatch(/<img|%%\{init/);
    expect(rootOf(next).children[2].icon).toBeUndefined();
    expect(mergeReply('bad', root.uid, rows, new Set([0]))).toBeNull();
    expect(mergeReply(code, 'gone', rows, new Set([0]))).toBeNull();
  });
  it.each(['    ', '\t'])('keeps existing siblings and maps their shifted UIDs with %j indentation', space => {
    const before = ['mindmap', `${space}Root`, `${space.repeat(2)}Left`, `${space.repeat(3)}Inner`, `${space.repeat(2)}Right`].join('\n');
    const t = rootOf(before);
    const merge = buildMerge(before, t.uid, compareReply(t, '- First\n  - Nested', 'children'), new Set([0, 1]))!;
    const after = rootOf(merge.code);
    expect(after.children.map(n => n.label)).toEqual(['First', 'Left', 'Right']);
    expect(after.children[0].children.map(n => n.label)).toEqual(['Nested']);
    expect(merge.uidMap.size).toBe(4);
    expect(merge.uidMap.get(t.children[0].uid)).toBe(after.children[1].uid);
    expect(merge.uidMap.get(t.children[0].children[0].uid)).toBe(after.children[1].children[0].uid);
    expect(merge.uidMap.get(t.children[1].uid)).toBe(after.children[2].uid);
  });
  it('keeps duplicate siblings distinct and applies to the explicitly chosen target', () => {
    const before = 'mindmap\n  Root\n    Same\n    Same\n      ::icon(fa fa-star)\n      :::myClass';
    const second = rootOf(before).children[1];
    const next = mergeReply(before, second.uid, compareReply(second, '- Chosen', 'children'), new Set([0]))!;
    const [first, changed] = rootOf(next).children;
    expect(first.children).toHaveLength(0);
    expect(changed.children.map(n => n.label)).toEqual(['Chosen']);
    expect(changed.icon).toBe(second.icon);
    expect(changed.classes).toEqual(second.classes);
  });
  it('limits large structural imports while keeping plain text available', () => {
    const reply = '- A\n'.repeat(2001);
    expect(suggestions(reply)).toEqual([]);
    expect(compareReply(target, reply, 'text')).toHaveLength(1);
  });
  it('retains comments, metadata and CRLF on the target', () => {
    const before = 'mindmap\r\n  Root\r\n    ::icon(fa fa-home)\r\n    :::important\r\n    Old\r\n';
    const t = rootOf(before);
    const next = mergeReply(before, t.uid, compareReply(t, '- New', 'children'), new Set([0]))!;
    expect(rootOf(next).icon).toBe(t.icon);
    expect(rootOf(next).classes).toEqual(t.classes);
    expect(next.replace('    ["New"]\r\n', '')).toBe(before);
  });
});

it('never forwards local credentials to remote or malformed origins', () => {
  for (const origin of ['https://example.com', 'http://localhost.evil.test', 'http://user@127.0.0.1', 'http://[::1]/path', 'http://:']) {
    expect(parseBridgeInfo(JSON.stringify({ origin, token: 'test' }))).toEqual({ error: 'not-running' });
  }
});
