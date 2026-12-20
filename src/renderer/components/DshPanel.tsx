import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Clock3, FileText, GitMerge, Pin, Send, X } from 'lucide-react';
import { buildMerge, changeText, compareReply, pathTo, planSend, scopes, type MergeMode, type Scope } from '@shared/dshMindmap';
import { getActiveTab, useAppStore, type TabDoc } from '../store/useAppStore';
import { baseline, connectionError, errors, label, notify as toast, patch, phases, pin, showPanel, targetOf, useHistory, type Entry, type MapHistory } from '../dsh/history';
import { checkDelivery, dispatch, hasImages, sendActiveTabToDsh } from '../dsh/delivery';
import { refreshDshStatus } from '../dsh/dshActions';
import './dshPanel.css';

const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

function SendForm({ tab, map }: { tab: TabDoc; map: MapHistory }) {
  const status = useAppStore(s => s.dshStatus);
  const sending = useAppStore(s => s.dshSending);
  const lang = useAppStore(s => s.lang);
  const [creating, setCreating] = useState(false);
  const [scope, setScope] = useState<Scope>('full');
  const live = status?.ok && status.target?.pageLive ? status.target : undefined;
  const target = targetOf(status, map);
  const old = baseline(map, target);
  const plan = useMemo(() => planSend(tab.code, scope, tab.selectedNodeId, old, lang), [tab.code, scope, tab.selectedNodeId, old, lang]);
  const problem = connectionError(status, map) ?? plan.error ?? (!plan.text?.trim() && !tab.attachments.length ? errors.empty : undefined);
  const create = async () => {
    if (!live || creating) return;
    setCreating(true);
    try {
      const result = await window.mermindAPI!.dsh.command({ action: 'create', sessionId: live.sessionId });
      if (result.ok) {
        if (useHistory.getState().maps[tab.id]) pin(tab.id, { sessionId: result.sessionId, title: result.title });
      }
      else toast(errors[result.code]);
    } catch { toast(errors.failed); } finally { setCreating(false); }
  };
  return <div className="dsh-form">
    <section>
      <div className="dsh-line"><strong>Empfänger</strong><small>{map.pinned ? 'Angeheftet' : 'Aktuelle DSH-Sitzung'}</small></div>
      <div className="dsh-target">{map.pinned ? <Pin size={16} /> : <ArrowRight size={16} />}
        <span title={target?.sessionId}>{target ? label(target) : 'Keine Sitzung ausgewählt'}</span></div>
      <div className="dsh-actions">
        <button disabled={!map.pinned || creating} onClick={() => pin(tab.id)}>DSH folgen</button>
        <button disabled={!live || creating || map.pinned?.sessionId === live.sessionId} title={live && label(live)}
          onClick={() => live && pin(tab.id, { sessionId: live.sessionId, title: live.title })}>Aktuelle Sitzung anheften</button>
        <button disabled={!live || !status?.ok || !status.canCreate || creating} onClick={() => void create()}>
          {creating ? 'Wird erstellt …' : 'Neue Sitzung'}</button>
      </div>
      {map.pinned && live && map.pinned.sessionId !== live.sessionId && <small>In DSH geöffnet · {label(live)}</small>}
    </section>
    <section><label htmlFor="dsh-scope">Inhalt</label>
      <select id="dsh-scope" value={scope} onChange={e => setScope(e.target.value as Scope)}>
        {Object.entries(scopes).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      <div className="dsh-line"><strong>Vorschau</strong><small>{tab.attachments.length === 1 ? '1 Bild' : `${tab.attachments.length} Bilder`}</small></div>
      {plan.text && <pre>{plan.text}</pre>}
      {problem && <p className="dsh-warning" role="status">{problem}</p>}
    </section>
    <div className="dsh-actions dsh-end"><button onClick={() => void refreshDshStatus()}>Verbindung prüfen</button>
      <button className="dsh-primary" disabled={!!problem || sending || creating} onClick={async () => {
        const sent = await sendActiveTabToDsh(scope, target?.sessionId);
        if (sent && useHistory.getState().view === 'send' && useAppStore.getState().activeTabId === tab.id) showPanel('history');
      }}><Send size={14} />{sending ? phases.sending : 'Senden'}</button></div>
  </div>;
}

function Preview({ tab, entry, close }: { tab: TabDoc; entry: Entry; close: () => void }) {
  const [mode, setMode] = useState<MergeMode>('children');
  const [confirmed, setConfirmed] = useState<string>();
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const conflict = tab.code !== entry.code;
  const ast = tab.parseError ? undefined : tab.mindmapAst;
  const [chosen, choose] = useState<string>();
  const uid = chosen ?? (conflict ? tab.selectedNodeId : entry.anchor) ?? ast?.root.uid;
  const options = useMemo(() => {
    const list: { uid: string; text: string }[] = [];
    if (ast && conflict) {
      const visit = (node: typeof ast.root, path: string) => {
        const text = path + node.label;
        list.push({ uid: node.uid, text: `${text} · Zeile ${node.lineNumber}` });
        node.children.forEach(child => visit(child, `${text} › `));
      };
      visit(ast.root, '');
    }
    return list;
  }, [ast, conflict]);
  const path = ast && uid ? pathTo(ast.root, uid) : [];
  const target = path.at(-1);
  const rows = useMemo(() => target ? compareReply(target, entry.reply ?? '', mode) : [], [target, entry.reply, mode]);
  const selected = new Set<number>();
  for (const row of rows) {
    if (!row.existing && !excluded.has(row.id) && (row.parent === undefined || rows[row.parent].existing || selected.has(row.parent))) selected.add(row.id);
  }
  const verified = !conflict || confirmed === JSON.stringify([tab.code, uid]);
  const merge = target && verified ? buildMerge(tab.code, target.uid, rows, selected) : null;
  const next = merge?.code;
  const apply = () => {
    const state = useAppStore.getState();
    if (!merge || !next || !target || state.activeTabId !== tab.id || getActiveTab(state).code !== tab.code) {
      toast('Die Mindmap hat sich geändert. Bitte die Vorschau erneut öffnen.');
      return;
    }
    state.updateActiveCode(next, { pushHistory: true, rememberView: true, selectNodeId: target.uid, expandUid: target.uid, mindmapUidMap: merge.uidMap });
    state.revealNodes(path.map(n => n.uid));
    patch(tab.id, entry.id, { merged: true });
    showPanel();
    toast('Änderungen übernommen. Mit „Rückgängig“ lassen sie sich in einem Schritt zurücknehmen.');
  };
  return <section className="dsh-preview">
    <div className="dsh-line"><strong>Änderungen prüfen</strong><small>{selected.size} neu</small></div>
    <p>Einfügen unter <b>{path.map(n => n.label).join(' › ') || '–'}</b></p>
    {conflict && options.length > 0 && <select aria-label="Zielknoten" value={uid ?? ''} onChange={e => {
      choose(e.target.value); setConfirmed(undefined); setExcluded(new Set());
    }}>{options.map(item => <option key={item.uid} value={item.uid}>{item.text}</option>)}</select>}
    {!target || ast?.warnings.length ? <p className="dsh-warning">Bitte eine gültige Mindmap und einen Zielknoten auswählen.</p> : <>
      {conflict && !verified && <div className="dsh-warning">Die Mindmap wurde nach dem Senden bearbeitet. Bitte den oben angezeigten Zielknoten prüfen.
        <button onClick={() => setConfirmed(JSON.stringify([tab.code, uid]))}>Aktuelles Ziel bestätigen</button></div>}
      <select aria-label="Einfügen als" value={mode} onChange={event => { setMode(event.target.value as MergeMode); setExcluded(new Set()); }}>
        <option value="children">Unterknoten ergänzen</option><option value="branch">Neuen Zweig anlegen</option><option value="text">Antwort als einen Knoten einfügen</option>
      </select>
      {rows.length === 0 && <small>Keine passenden Knoten gefunden oder Antwort zu lang. Die Antwort kann als Text eingefügt werden.</small>}
      {rows.map(row => <label className="dsh-row" key={row.id} style={{ paddingLeft: Math.min(180, row.depth * 18) }}>
        {row.existing ? <Check size={14} /> : <input type="checkbox" checked={selected.has(row.id)} disabled={row.parent !== undefined && !rows[row.parent].existing && !selected.has(row.parent)}
          onChange={() => { const changed = new Set(excluded); if (changed.has(row.id)) changed.delete(row.id); else changed.add(row.id); setExcluded(changed); }} />}
        <span>{row.label}</span>{row.existing && <small>Vorhanden</small>}
      </label>)}
      {verified && selected.size > 0 && !next && <p className="dsh-warning">Die Struktur konnte nicht sicher übernommen werden. Bitte die Auswahl und Einrückung prüfen.</p>}
      {next && <details><summary>Quelltext vergleichen</summary><pre>{changeText(tab.code, next)}</pre></details>}
    </>}
    <div className="dsh-actions dsh-end"><button onClick={close}>Verwerfen</button>
      <button className="dsh-primary" disabled={!next} onClick={apply}><GitMerge size={14} />Auswahl übernehmen</button></div>
  </section>;
}

function HistoryItem({ tab, entry }: { tab: TabDoc; entry: Entry }) {
  const [preview, setPreview] = useState(false);
  const sending = useAppStore(s => s.dshSending);
  const api = window.mermindAPI!.dsh;
  const open = async () => {
    try {
      const result = await api.command({ action: 'open', sessionId: entry.sessionId });
      toast(result.ok ? 'Anfrage zum Öffnen an DSH gesendet.' : errors[result.code]);
    } catch { toast(errors.failed); }
  };
  const openFile = async () => {
    const current = await checkDelivery(tab.id, entry, true);
    if (current?.phase !== 'written') return;
    const file = current.outputFile;
    const dir = current.outputDir;
    if (!file || !dir || !await api.openOutput({ outputFile: file, outputDir: dir }).catch(() => false)) toast('Datei konnte nicht geöffnet werden.');
  };
  const retry = entry.phase === 'rejected' || entry.phase === 'uncertain';
  const repeat = entry.phase === 'canceled' || entry.phase === 'failed';
  const success = entry.phase === 'written';
  return <article>
    <div className="dsh-line"><strong className={success ? 'dsh-success' : retry || repeat || entry.phase === 'write-failed' ? 'dsh-issue' : ''} role="status">{phases[entry.phase]}</strong>
      <time dateTime={new Date(entry.time).toISOString()}>{date.format(entry.time)}</time></div>
    <div className="dsh-line"><span title={entry.sessionId}>{label(entry)}</span><small>{scopes[entry.scope]}</small></div>
    {entry.error && <p className="dsh-warning">{errors[entry.error]}</p>}
    {entry.phase === 'write-failed' && <p className="dsh-warning">Die Antwort liegt vor. Bitte den Ausgabeordner prüfen und nur das Speichern wiederholen.</p>}
    <details><summary>Sendung anzeigen{entry.images ? ` · ${entry.images} ${entry.images === 1 ? 'Bild' : 'Bilder'}` : ''}</summary><pre>{entry.text}</pre></details>
    {entry.reply && <details open={preview || undefined}><summary>Antwort anzeigen</summary><pre>{entry.reply}</pre></details>}
    <div className="dsh-actions">
      <button onClick={() => void open()}>Sitzung öffnen</button>
      <button onClick={() => pin(tab.id, { sessionId: entry.sessionId, title: entry.title })}>Anheften</button>
      {success && <button onClick={() => void openFile()} title={entry.outputFile}><FileText size={14} />Datei öffnen</button>}
      {entry.reply && <button onClick={() => void navigator.clipboard.writeText(entry.reply!).then(() => toast('Antwort kopiert.'), () => toast('Kopieren fehlgeschlagen.'))}>Antwort kopieren</button>}
      {entry.reply && tab.mindmapAst && !preview && <button onClick={() => setPreview(true)}><GitMerge size={14} />{entry.merged ? 'Erneut prüfen' : 'In Mindmap übernehmen'}</button>}
      {entry.phase === 'write-failed' && <button onClick={() => void checkDelivery(tab.id, entry, true, true)}>Nur Speichern wiederholen</button>}
      {entry.phase === 'uncertain' && <button onClick={() => void checkDelivery(tab.id, entry, true)}>Empfang prüfen</button>}
      {(repeat || retry) && hasImages(entry) && <button disabled={sending} title={`An ursprüngliche Sitzung senden · ${label(entry)}`}
        onClick={() => void dispatch(tab.id, repeat ? { ...entry, id: crypto.randomUUID(), time: Date.now(), accepted: false, reply: undefined, merged: false } : entry, true)}>
        {repeat ? 'Als neue Anfrage senden' : 'Erneut senden'}</button>}
    </div>
    {(repeat || retry) && !hasImages(entry) && <small>Bilder sind nicht mehr im Speicher. Bitte erneut anhängen und neu senden.</small>}
    {preview && <Preview tab={tab} entry={entry} close={() => setPreview(false)} />}
  </article>;
}

export function DshPanel() {
  const tab = useAppStore(getActiveTab);
  const view = useHistory(s => s.view);
  const map = useHistory(s => s.maps[tab.id]);
  const storageError = useHistory(s => s.storageError);
  const message = useHistory(s => s.notice);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (view) dialog.current?.showModal();
    else dialog.current?.close();
  }, [!!view]);
  if (!window.mermindAPI?.dsh) return null;
  return <dialog ref={dialog} lang="de" aria-label="DSH · Senden und Verlauf" className="dsh-panel"
    onCancel={() => showPanel()} onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === dialog.current) showPanel(); }}>
    {view && <div key={tab.id}>
      <header><div className="dsh-line"><strong>DSH</strong><span title={tab.title}>{tab.title}</span>
        <button aria-label="Schließen" title="Schließen" onClick={() => showPanel()}><X size={17} /></button></div>
        <nav><button aria-pressed={view === 'send'} onClick={() => showPanel('send')}><Send size={15} />Senden</button>
          <button aria-pressed={view === 'history'} onClick={() => showPanel('history')}><Clock3 size={15} />Sendeverlauf{map?.entries.length ? ` · ${map.entries.length}` : ''}</button></nav>
      </header>
      {storageError && <p className="dsh-warning">Der Verlauf kann nur vorübergehend gespeichert werden.</p>}
      {!map ? <p>Verlauf wird geladen …</p> : view === 'send' ? <SendForm tab={tab} map={map} /> :
        map.entries.length ? map.entries.map(entry => <HistoryItem key={entry.id} entry={entry} tab={tab} />) :
          <div className="dsh-empty"><Clock3 size={30} /><strong>Noch keine Sendungen</strong><span>Der Verlauf dieses Diagramms erscheint hier.</span></div>}
      {message && <div role="status" className="dsh-notice">{message}</div>}
    </div>}
  </dialog>;
}
