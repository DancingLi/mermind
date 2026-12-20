import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dshCommand, getDshStatus, resolveOutputPath, sendToDsh } from '../src/main/dshBridge';
import { buildMerge, compareReply } from '@shared/dshMindmap';
import { getActiveTab, useAppStore } from '@renderer/store/useAppStore';
import { baseline, connectionError, targetOf, type Entry } from '@renderer/dsh/history';

const id = '01234567-0123-4567-89ab-0123456789ab';
const sessionId = 'session-one';
const session = { sessionId, title: 'Arbeit' };
const status = { ok: true, version: 2, canPrompt: true, canCreate: true, target: { ...session, pageLive: true }, outputDir: '', outputFile: null } as const;
const request = { text: 'A', images: [], clientRequestId: id, expectedSessionId: sessionId };
const reply = { ok: true, sessionId, requestId: `mermind-${id}`, phase: 'written', reply: 'Antwort' };
const json = (data: unknown) => new Response(JSON.stringify(data));

describe('DSH main process', () => {
  let dir: string;
  const fetchApi = vi.fn<typeof fetch>();
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mermind-main-'));
    const file = join(dir, 'bridge.json');
    writeFileSync(file, JSON.stringify({ origin: 'http://127.0.0.1:4567', token: 'test-only' }));
    vi.stubEnv('MERMIND_DSH_BRIDGE_FILE', file);
    vi.stubGlobal('fetch', fetchApi.mockReset());
  });
  afterEach(() => {
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
    if (dir.startsWith(join(tmpdir(), 'mermind-main-'))) rmSync(dir, { recursive: true, force: true });
  });
  it('rejects unguarded requests and downgrades before posting data', async () => {
    expect((await sendToDsh({ ...request, sessionId })).ok).toBe(false);
    expect((await sendToDsh({ ...request, expectedSessionId: undefined })).ok).toBe(false);
    expect(fetchApi).not.toHaveBeenCalled();
    fetchApi.mockResolvedValueOnce(json({ ...status, version: 1 }));
    expect(await sendToDsh(request)).toMatchObject({ code: 'upgrade' });
    expect(fetchApi).toHaveBeenCalledTimes(1);
  });
  it('keeps the token in the main process and rejects redirects and mismatched responses', async () => {
    fetchApi.mockResolvedValueOnce(json({ ...status, token: 'test-only' })).mockResolvedValueOnce(json(status))
      .mockResolvedValueOnce(json(reply)).mockResolvedValueOnce(json(status)).mockResolvedValueOnce(json({ ...reply, sessionId: 'session-other' }));
    expect(await getDshStatus()).toEqual(status);
    expect(await sendToDsh(request)).toMatchObject({ ok: true, sessionId, requestId: reply.requestId });
    expect((await sendToDsh(request)).ok).toBe(false);
    for (const [url, init] of fetchApi.mock.calls) {
      expect(String(url)).toMatch(/^http:\/\/127\.0\.0\.1:4567\/plugin\/mermind-bridge\//);
      expect(init?.redirect).toBe('error');
      expect(init?.headers).toMatchObject({ authorization: 'Bearer test-only' });
      if (init?.method === 'POST') expect(JSON.parse(String(init.body))).toMatchObject(request);
    }
  });
  it('validates both IDs and phase while retrying the write without sending a prompt', async () => {
    const cmd = { action: 'result', sessionId, requestId: reply.requestId, retryWrite: true } as const;
    for (const body of [{ ...reply, requestId: 'wrong' }, { ...reply, phase: 'arbitrary' }, { ...reply, sessionId: 'session-other' }]) {
      fetchApi.mockResolvedValueOnce(json(body));
      expect((await dshCommand(cmd)).ok).toBe(false);
    }
    fetchApi.mockResolvedValueOnce(json(reply));
    expect(await dshCommand(cmd)).toMatchObject({ ok: true, reply: 'Antwort', phase: 'written' });
    expect(fetchApi.mock.calls.every(([url]) => String(url).endsWith('/result'))).toBe(true);
  });
  it('opens regular Markdown files only in the actual output directory', () => {
    mkdirSync(join(dir, 'out'));
    const file = join(dir, 'answer.md');
    writeFileSync(file, 'A');
    expect(resolveOutputPath(file, dir)).toBe(file);
    expect(resolveOutputPath(file, join(dir, 'out'))).toBeNull();
    expect(resolveOutputPath(join(dir, 'bridge.json'), dir)).toBeNull();
    expect(resolveOutputPath(join(dir, 'missing.md'), dir)).toBeNull();
  });
});

it('keeps the last accepted baseline per recipient and refuses stale follow targets', () => {
  const original: Entry = { id, ...session, scope: 'full', code: 'A', text: 'A', images: 0, time: 1, phase: 'written', accepted: true, follow: false };
  const other = { title: 'B', sessionId: 'session-other' };
  const map = { entries: [{ ...original, accepted: false, code: 'ignored' }, { ...original, ...other, code: 'B' }, original] };
  expect(baseline(map, session)).toBe('A');
  expect(baseline(map, other)).toBe('B');
  const stale = { ...status, target: { ...status.target, pageLive: false } };
  expect(targetOf(stale, map)).toBeUndefined();
  expect(connectionError(stale, map)).toContain('Keine aktive Sitzung');
  expect(targetOf(stale, { ...map, pinned: other })).toEqual(other);
});

it('restores folded siblings, selection and original source together on undo and redo', () => {
  const code = 'mindmap\n    Plan\n        A\n            Child\n        B';
  const store = useAppStore.getState();
  const active = () => getActiveTab(useAppStore.getState());
  store.addNewTab({ title: 'Test', code });
  const root = active().mindmapAst!.root, first = root.children[0];
  store.toggleCollapseUid(first.uid);
  store.setSelection({ nodeId: first.uid });
  const merge = buildMerge(code, root.uid, compareReply(root, '- New', 'children'), new Set([0]))!;
  store.updateActiveCode(merge.code, { rememberView: true, selectNodeId: root.uid, mindmapUidMap: merge.uidMap });
  const shifted = active().mindmapAst!.root.children[1].uid;
  expect(active().collapsedUids).toEqual([shifted]);
  store.undo();
  expect(active()).toMatchObject({ code, selectedNodeId: first.uid, collapsedUids: [first.uid] });
  store.redo();
  expect(active()).toMatchObject({ code: merge.code, selectedNodeId: root.uid, collapsedUids: [shifted] });
});
