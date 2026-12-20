import { create } from 'zustand';
import type { DshErrorCode, DshPhase, DshStatus } from '@shared/dshBridge';
import type { Scope } from '@shared/dshMindmap';
import { useAppStore, type TabDoc } from '../store/useAppStore';

export interface Session { sessionId: string; title: string | null }
export interface Entry extends Session {
  id: string;
  time: number;
  phase: DshPhase | 'sending' | 'uncertain' | 'rejected';
  error?: DshErrorCode;
  scope: Scope;
  anchor?: string;
  code: string;
  text: string;
  images: number;
  follow: boolean;
  reply?: string;
  outputFile?: string;
  outputDir?: string;
  accepted?: boolean;
  merged?: boolean;
}
export interface MapHistory { pinned?: Session; entries: Entry[] }
export const empty: MapHistory = { entries: [] };
export const activePhases = new Set<Entry['phase']>(['queued', 'generating', 'completed']);
export const useHistory = create<{
  maps: Record<string, MapHistory>;
  view?: 'send' | 'history';
  storageError?: boolean;
  notice?: string;
}>(() => ({ maps: {} }));

export const phases: Record<Entry['phase'], string> = {
  sending: 'Wird gesendet', queued: 'In der Warteschlange', generating: 'Antwort wird erstellt',
  completed: 'Antwort fertig', written: 'Gespeichert', 'write-failed': 'Speichern fehlgeschlagen',
  canceled: 'Abgebrochen', failed: 'Antwort fehlgeschlagen', rejected: 'Senden fehlgeschlagen',
  uncertain: 'Empfang unbestätigt',
};
export const errors: Record<DshErrorCode, string> = {
  'not-installed': 'DSH-Brücke nicht installiert. Bitte das Modul in DSH aktivieren.',
  'not-running': 'DSH ist nicht erreichbar.', unauthorized: 'Zugriff verweigert. Bitte die DSH-Brücke neu starten.',
  subagent: 'Diese Sitzung gehört einem Unteragenten. Bitte eine eigene Sitzung auswählen.',
  'too-large': 'Die Sendung ist zu groß. Bitte weniger Bilder oder einen kleineren Zweig auswählen.',
  'no-session': 'Keine aktive Sitzung. Bitte eine Sitzung in DSH öffnen.',
  'target-changed': 'Die Sitzung hat gewechselt. Bitte das Ziel prüfen und erneut senden.',
  'unknown-request': 'Für diese Sendung liegt keine Bestätigung vor.',
  'navigation-unavailable': 'DSH-Fenster nicht bereit. Bitte kurz warten und erneut versuchen.',
  upgrade: 'Bitte die DSH-Brücke auf Version 0.4.0 oder höher aktualisieren.',
  empty: 'Das Diagramm ist leer.', 'too-many-images': 'Zu viele Bilder. Maximal 16 Bilder sind erlaubt.',
  'bad-image': 'Ein Bild ist ungültig oder zu groß.', 'attachment-rejected': 'Das Modell hat den Anhang abgelehnt.',
  timeout: 'Zeitüberschreitung. Bitte den Empfang prüfen.', failed: 'Der Vorgang ist fehlgeschlagen.',
};
export function targetOf(status: DshStatus | null, map: MapHistory): Session | undefined {
  if (map.pinned) return map.pinned;
  if (status?.ok && status.target?.pageLive) return { sessionId: status.target.sessionId, title: status.target.title };
}
export function connectionError(status: DshStatus | null, map: MapHistory): string | undefined {
  if (!status) return 'Verbindung wird geprüft …';
  if (!status.ok) return errors[status.code];
  if (status.version < 2) return errors.upgrade;
  if (!status.canPrompt) return errors['not-running'];
  if (!targetOf(status, map)) return errors['no-session'];
}
export const label = (session: Session) => session.title || `Ohne Titel · ${session.sessionId.slice(8, 16)}`;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
export function notify(message: string) {
  if (!useHistory.getState().view) return useAppStore.getState().showToast(message, 4000);
  clearTimeout(noticeTimer);
  useHistory.setState({ notice: message });
  noticeTimer = setTimeout(() => useHistory.setState({ notice: undefined }), 4000);
}
export const showPanel = (view?: 'send' | 'history') => useHistory.setState({ view, notice: undefined });
export const historyOf = (id: string) => useHistory.getState().maps[id] ?? empty;
export function baseline(map: MapHistory, session?: Session): string | undefined {
  return map.entries.find(e => e.accepted && e.sessionId === session?.sessionId)?.code;
}

// The renderer database belongs to this installation. File paths are keys only,
// never sent to DSH. Attachments, tokens and UI state stay out of the database.
let database: Promise<IDBDatabase> | undefined;
function db() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('mermind-dsh', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('maps');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const keyFor = (tab: TabDoc) => tab.filePath ? `file:${tab.filePath}` : `draft:${tab.id}`;
const keys = new Map<string, string>();
const loading = new Map<string, Promise<void>>();
function storageError() { useHistory.setState({ storageError: true }); }
async function save(key: string, map: MapHistory) {
  const storage = await db();
  const transaction = storage.transaction('maps', 'readwrite');
  transaction.onabort = storageError;
  transaction.objectStore('maps').put(map, key);
}
function put(id: string, map: MapHistory) {
  useHistory.setState(s => ({ maps: { ...s.maps, [id]: map } }));
  void save(keys.get(id) ?? `draft:${id}`, map).catch(storageError);
}
export function loadMap(tab: TabDoc): Promise<void> {
  const id = tab.id, key = keyFor(tab);
  if (keys.has(id)) {
    if (keys.get(id) !== key) {
      keys.set(id, key);
      if (useHistory.getState().maps[id]) put(id, historyOf(id));
    }
    return loading.get(id) ?? Promise.resolve();
  }
  keys.set(id, key);
  const job = (async () => {
    let map = empty;
    try {
      const storage = await db();
      map = await new Promise<MapHistory>((resolve, reject) => {
        const req = storage.transaction('maps').objectStore('maps').get(key);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result ?? empty);
      });
      map = { pinned: map.pinned, entries: map.entries.map(e => e.phase === 'sending' ? { ...e, phase: 'uncertain' } : e) };
    } catch { storageError(); map = empty; }
    if (!keys.has(id)) return;
    useHistory.setState(s => ({ maps: { ...s.maps, [id]: map } }));
    if (keys.get(id) !== key) put(id, map);
  })();
  loading.set(id, job);
  return job;
}
export function observeMaps() {
  const load = (tabs: TabDoc[]) => {
    const open = new Set(tabs.map(tab => tab.id));
    const maps = { ...useHistory.getState().maps };
    let changed = false;
    for (const id of keys.keys()) {
      if (open.has(id)) continue;
      keys.delete(id);
      loading.delete(id);
      delete maps[id];
      changed = true;
    }
    if (changed) useHistory.setState({ maps });
    tabs.forEach(tab => { void loadMap(tab); });
  };
  load(useAppStore.getState().tabs);
  return useAppStore.subscribe((s, prev) => { if (s.tabs !== prev.tabs) load(s.tabs); });
}
export function pin(id: string, pinned?: Session) { put(id, { ...historyOf(id), pinned }); }
export function upsert(id: string, entry: Entry) {
  const map = historyOf(id);
  const entries = map.entries.some(e => e.id === entry.id)
    ? map.entries.map(e => e.id === entry.id ? entry : e) : [entry, ...map.entries];
  put(id, { ...map, entries: entries.filter((e, index) => index < 30 || e.phase === 'uncertain' || activePhases.has(e.phase) || e.phase === 'sending') });
}
export function patch(id: string, requestId: string, change: Partial<Entry>) {
  const entry = historyOf(id).entries.find(e => e.id === requestId);
  if (entry) upsert(id, { ...entry, ...change });
}
