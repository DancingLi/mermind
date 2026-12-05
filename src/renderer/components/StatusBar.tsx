import React from 'react';
import { countMindmapNodes } from '@shared/mermaid/mindmapOps';
import { countOrgChartNodes } from '@shared/mermaid/orgchartOps';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { fmt, getDict } from '../i18n';
import { DshStatusIndicator } from './DshControls';

export const StatusBar: React.FC = () => {
  const tab = useAppStore(getActiveTab);
  const lang = useAppStore((s) => s.lang);
  const setUpdateModalOpen = useAppStore((s) => s.setUpdateModalOpen);
  const dict = getDict(lang);
  const appVersion = window.mermindAPI?.appVersion;

  const dirty = tab.code !== tab.savedCode;
  const kind = tab.detection.kind;

  let statsText = '';
  let tipText = '';

  if (kind === 'mindmap' && tab.mindmapAst) {
    statsText = fmt(dict.statusBar.nodes, { count: countMindmapNodes(tab.mindmapAst.root) });
    tipText = dict.statusBar.dragTipMindmap;
  } else if (kind === 'flowchart' && tab.flowchartAst) {
    const pinned = tab.flowchartAst.nodes.filter((n) => Boolean(n.manualPosition)).length;
    statsText = `${fmt(dict.statusBar.nodes, { count: tab.flowchartAst.nodes.length })} · ${fmt(
      dict.statusBar.edges,
      { count: tab.flowchartAst.edges.length },
    )}${pinned > 0 ? ` · ${fmt(dict.statusBar.manualPinned, { count: pinned })}` : ''}`;
    tipText = dict.statusBar.dragTipFlowchart;
  } else if (kind === 'gantt' && tab.ganttAst) {
    statsText = `${fmt(dict.statusBar.sections, { count: tab.ganttAst.sections.length })} · ${fmt(
      dict.statusBar.tasks,
      { count: tab.ganttAst.tasks.length },
    )}`;
    tipText = dict.statusBar.dragTipGantt;
  } else if (kind === 'sequence' && tab.sequenceAst) {
    const msgCount = tab.sequenceAst.items.filter((it) => it.type === 'message').length;
    statsText = `${fmt(dict.statusBar.participants, {
      count: tab.sequenceAst.participants.length,
    })} · ${fmt(dict.statusBar.messages, { count: msgCount })}`;
    tipText = dict.statusBar.dragTipSequence;
  } else if (kind === 'orgchart' && tab.orgchartAst) {
    statsText = fmt(dict.statusBar.members, { count: countOrgChartNodes(tab.orgchartAst.root) });
    tipText = dict.statusBar.dragTipOrgChart;
  } else if (kind === 'network' && tab.networkAst) {
    statsText = `${fmt(dict.statusBar.nodes, { count: tab.networkAst.nodes.length })} · ${fmt(
      dict.statusBar.edges,
      { count: tab.networkAst.edges.length },
    )}`;
    tipText = dict.statusBar.dragTipNetwork;
  } else {
    statsText = tab.detection.rawType;
  }

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-[var(--mm-border)] bg-[var(--mm-surface)] px-3 text-[11px] text-[var(--mm-text-muted)]">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--mm-text)]">
          <span
            className={[
              'h-2 w-2 rounded-full',
              kind === 'mindmap'
                ? 'bg-emerald-500'
                : kind === 'flowchart'
                  ? 'bg-blue-500'
                  : kind === 'gantt'
                    ? 'bg-amber-500'
                    : kind === 'sequence'
                      ? 'bg-cyan-500'
                      : kind === 'orgchart'
                        ? 'bg-indigo-500'
                        : kind === 'network'
                          ? 'bg-teal-500'
                          : 'bg-violet-500',
            ].join(' ')}
          />
          {kind === 'mindmap'
            ? dict.statusBar.mindmap
            : kind === 'flowchart'
              ? dict.statusBar.flowchart
              : kind === 'gantt'
                ? dict.statusBar.gantt
                : kind === 'sequence'
                  ? dict.statusBar.sequence
                  : kind === 'orgchart'
                    ? dict.statusBar.orgchart
                    : kind === 'network'
                      ? dict.statusBar.network
                      : `${dict.statusBar.other} (${tab.detection.rawType})`}
        </span>
        <span>{statsText}</span>
      </div>

      {tipText && <span className="hidden truncate px-4 lg:inline">{tipText}</span>}

      <div className="flex items-center gap-3">
        <DshStatusIndicator />
        {tab.filePath && (
          <span className="hidden max-w-[260px] truncate font-mono text-[10px] md:inline">
            {tab.filePath}
          </span>
        )}
        <span className={dirty ? 'font-medium text-amber-600 dark:text-amber-400' : ''}>
          {dirty ? dict.statusBar.unsaved : dict.statusBar.saved}
        </span>
        {appVersion && window.mermindAPI?.updater && (
          <button
            type="button"
            title={dict.updater.statusCheckTooltip}
            onClick={() => {
              setUpdateModalOpen(true);
              void window.mermindAPI?.updater.checkForUpdates(true);
            }}
            className="rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--mm-text-muted)] transition hover:bg-[var(--mm-surface-muted)] hover:text-[var(--mm-text)]"
          >
            v{appVersion}
          </button>
        )}
      </div>
    </footer>
  );
};
