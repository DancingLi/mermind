import type { DshAttachment, DshSendResult, DshResponse } from '@shared/dshBridge';
import { planSend, type Scope } from '@shared/dshMindmap';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { activePhases, baseline, connectionError, errors, historyOf, loadMap, notify as toast, patch, phases, targetOf, upsert, type Entry } from './history';

const images = new Map<string, DshAttachment[]>();
const checking = new Set<string>();
const error = { ok: false, code: 'failed', message: '' } as const;

export function hasImages(e: Entry) { return !e.images || images.has(e.id); }

function confirmDelivery(tabId: string, entry: Entry) {
  for (const image of images.get(entry.id) ?? []) useAppStore.getState().removeAttachment(tabId, image.id);
  images.delete(entry.id);
}

export async function dispatch(tabId: string, entry: Entry, resend = false) {
  const api = window.mermindAPI?.dsh;
  const store = useAppStore.getState();
  if (!api || store.dshSending || !hasImages(entry)) return false;
  const map = historyOf(tabId);
  const target = targetOf(store.dshStatus, map);
  if (!resend && (target?.sessionId !== entry.sessionId || Boolean(map.pinned) === entry.follow)) {
    toast(errors['target-changed']);
    return false;
  }
  const status = store.dshStatus;
  if (!status?.ok || status.version < 2 || !status.canPrompt) {
    toast(connectionError(status, map) ?? errors['not-running']);
    return false;
  }
  store.setDshSending(true);
  upsert(tabId, { ...entry, phase: 'sending', error: undefined });
  try {
    const result: DshSendResult = await api.send({
      text: entry.text, images: images.get(entry.id) ?? [], clientRequestId: entry.id,
      ...(entry.follow && !resend ? { expectedSessionId: entry.sessionId } : { sessionId: entry.sessionId }),
    }).catch(() => error);
    if (!result.ok) {
      const phase = ['timeout', 'not-running', 'failed'].includes(result.code) ? 'uncertain' : 'rejected';
      patch(tabId, entry.id, { phase, error: result.code });
      toast(errors[result.code]);
      return false;
    }
    confirmDelivery(tabId, entry);
    patch(tabId, entry.id, { title: result.title ?? entry.title, phase: 'queued', accepted: true });
    toast(`DSH · ${phases.queued}`);
    return true;
  } finally {
    store.setDshSending(false);
    window.dispatchEvent(new Event('mermind-dsh-sent'));
  }
}

export async function sendActiveTabToDsh(scope: Scope = 'full', expectedTarget?: string) {
  const store = useAppStore.getState();
  const tab = getActiveTab(store);
  if (store.dshSending) return false;
  await loadMap(tab);
  if (getActiveTab(useAppStore.getState()) !== tab) { toast('Das Diagramm hat sich geändert. Bitte erneut prüfen.'); return false; }
  const map = historyOf(tab.id);
  const target = targetOf(store.dshStatus, map);
  const reason = connectionError(store.dshStatus, map);
  if (!target || reason) { toast(reason ?? errors['no-session']); return false; }
  if (expectedTarget && expectedTarget !== target.sessionId) { toast(errors['target-changed']); return false; }
  const plan = planSend(tab.code, scope, tab.selectedNodeId, baseline(map, target), store.lang);
  if (plan.error !== undefined) { toast(plan.error); return false; }
  const id = crypto.randomUUID();
  if (tab.attachments.length) images.set(id, tab.attachments);
  return dispatch(tab.id, { ...target, id, phase: 'sending', time: Date.now(), code: tab.code,
    scope, follow: !map.pinned, text: plan.text, anchor: plan.anchor, images: tab.attachments.length });
}

export async function checkDelivery(tabId: string, entry: Entry, manual = false, retryWrite = false) {
  const api = window.mermindAPI?.dsh;
  if (!api || checking.has(entry.id)) return;
  checking.add(entry.id);
  try {
    const response: DshResponse = await api.command({ action: 'result', sessionId: entry.sessionId,
      requestId: `mermind-${entry.id}`, retryWrite }).catch(() => error);
    if (!response.ok) {
      if (manual) toast(errors[response.code]);
      if ((response.code === 'unknown-request' || response.code === 'no-session') && entry.phase !== 'uncertain') {
        patch(tabId, entry.id, { phase: 'uncertain', error: response.code });
      }
      return;
    }
    const { phase, reply, title, outputDir, outputFile } = response;
    if (!phase) return;
    if (phase === entry.phase && !manual && (title ?? entry.title) === entry.title) return;
    confirmDelivery(tabId, entry);
    patch(tabId, entry.id, { phase, reply, title: title ?? entry.title, outputDir, outputFile, accepted: true, error: undefined });
    if (manual || phase === 'write-failed') toast(phases[phase]);
    return response;
  } finally { checking.delete(entry.id); }
}

export function pollDeliveries() {
  const store = useAppStore.getState();
  if (!store.dshStatus?.ok || store.dshStatus.version < 2) return false;
  let pending = false;
  for (const tab of store.tabs) {
    for (const entry of historyOf(tab.id).entries) {
      if (!activePhases.has(entry.phase) && !(entry.phase === 'uncertain' && Date.now() - entry.time < 120000)) continue;
      pending = true;
      void checkDelivery(tab.id, entry);
    }
  }
  const retained = new Set(store.tabs.flatMap(tab => historyOf(tab.id).entries.map(e => e.id)));
  for (const id of images.keys()) if (!retained.has(id)) images.delete(id);
  return pending;
}
