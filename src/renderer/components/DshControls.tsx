import React from 'react';
import { ChevronDown, ImagePlus, Loader2, Send, X } from 'lucide-react';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { getDict } from '../i18n';
import {
  attachFromPicker,
  sendActiveTabToDsh,
} from '../dsh/dshActions';

import { connectionError, empty, label, phases, showPanel, targetOf, useHistory } from '../dsh/history';

const btnCls =
  'inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-[var(--mm-text)] transition hover:bg-[var(--mm-surface-muted)] disabled:opacity-35 disabled:pointer-events-none';

/** Attach images, send to the configured recipient or preview a subset. */
export const DshToolbarControls: React.FC = () => {
  const lang = useAppStore((s) => s.lang);
  const status = useAppStore((s) => s.dshStatus);
  const sending = useAppStore((s) => s.dshSending);
  const attachmentCount = useAppStore((s) => getActiveTab(s).attachments.length);
  const dict = getDict(lang);
  const tabId = useAppStore(s => s.activeTabId);
  const map = useHistory(s => s.maps[tabId] ?? empty);
  if (!window.mermindAPI?.dsh) return null;
  const target = targetOf(status, map);
  const problem = connectionError(status, map);
  const tooltip = problem || `Gesamtes Diagramm senden · ${target && label(target)} (Strg/⌘ + Umschalt + Eingabe)`;

  return (
    <>
      <button
        type="button"
        data-toolbar-control="attach-image"
        onClick={() => void attachFromPicker()}
        title={dict.dsh.attachTip}
        className={btnCls}
      >
        <ImagePlus className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">{dict.dsh.attach}</span>
        {attachmentCount > 0 && (
          <span className="rounded-full bg-[var(--mm-accent-soft)] px-1.5 text-[10px] font-semibold text-[var(--mm-accent)]">
            {attachmentCount}
          </span>
        )}
      </button>
      {/* Icon only; the tooltip names the target session and screen readers get the label. */}
      <button
        type="button"
        data-toolbar-control="send-dsh"
        onClick={() => void sendActiveTabToDsh()}
        disabled={sending || !!problem}
        title={tooltip}
        aria-label={sending ? phases.sending : tooltip}
        lang="de"
        aria-busy={sending}
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
      >
        {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        data-toolbar-control="dsh-options"
        className={btnCls}
        lang="de"
        title="Sitzung und Sendeoptionen"
        aria-label="Sitzung und Sendeoptionen"
        onClick={() => showPanel('send')}
      >
        DSH <ChevronDown size={14} />
      </button>
    </>
  );
};

/** Thumbnails of the images that go out with the next send. */
export const AttachmentTray: React.FC = () => {
  const tab = useAppStore(getActiveTab);
  const lang = useAppStore((s) => s.lang);
  const removeAttachment = useAppStore((s) => s.removeAttachment);
  const clearAttachments = useAppStore((s) => s.clearAttachments);
  const dict = getDict(lang);
  if (tab.attachments.length === 0) return null;

  return (
    <div className="flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-t border-[var(--mm-border)] bg-[var(--mm-surface)] px-3">
      <span className="shrink-0 text-[11px] font-medium text-[var(--mm-text-muted)]">
        {dict.dsh.attachmentsTitle}
      </span>
      {tab.attachments.map((attachment) => (
        <div
          key={attachment.id}
          title={attachment.name}
          className="group relative h-10 w-10 shrink-0 overflow-hidden rounded-md border border-[var(--mm-border)] bg-[var(--mm-bg)]"
        >
          <img
            src={`data:${attachment.mediaType};base64,${attachment.data}`}
            alt={attachment.name}
            className="h-full w-full object-cover"
            draggable={false}
          />
          <button
            type="button"
            onClick={() => removeAttachment(tab.id, attachment.id)}
            title={dict.dsh.removeAttachment}
            aria-label={`${dict.dsh.removeAttachment}: ${attachment.name}`}
            className="absolute right-0 top-0 hidden h-4 w-4 items-center justify-center rounded-bl-md bg-slate-900/75 text-white group-hover:flex"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => clearAttachments(tab.id)}
        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)] hover:text-[var(--mm-text)]"
      >
        {dict.dsh.clearAttachments}
      </button>
    </div>
  );
};

/** A send is acknowledged before generation, and writing is a separate step. */
export const DshStatusIndicator: React.FC = () => {
  const status = useAppStore(s => s.dshStatus);
  const tabId = useAppStore(s => s.activeTabId);
  const map = useHistory(s => s.maps[tabId] ?? empty);
  if (!window.mermindAPI?.dsh) return null;
  const target = targetOf(status, map);
  const problem = connectionError(status, map);
  const last = map.entries[0];
  const state = last ? phases[last.phase] : map.pinned ? 'Angeheftet' : 'Verbunden';
  const caption = problem || `${state} · ${last ? label(last) : target && label(target)}`;
  const dot = problem || (last && ['uncertain', 'rejected', 'write-failed', 'failed', 'canceled'].includes(last.phase))
    ? 'bg-amber-500' : last && last.phase !== 'written' ? 'bg-sky-500' : 'bg-emerald-500';
  return (
    <button lang="de" type="button" onClick={() => showPanel('history')} title={`Sendeverlauf öffnen · ${caption}`}
      aria-label={`Sendeverlauf öffnen · ${caption}`}
      className="inline-flex max-w-[270px] items-center gap-1.5 rounded px-1.5 py-0.5 transition hover:bg-[var(--mm-surface-muted)] hover:text-[var(--mm-text)]">
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span className="truncate" role="status">DSH · {caption}</span>
    </button>
  );
};
