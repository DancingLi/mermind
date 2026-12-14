import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownRight,
  MoveUpLeft,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  GanttTaskTag,
  NetworkEdgeStyle,
  NetworkNodeShape,
  NetworkNodeSize,
  NodeVisualStyle,
  SequenceArrowType,
  SequenceNotePlacement,
  SequenceParticipantKind,
} from '@shared/types';
import {
  addGanttTask,
  deleteGanttSection,
  deleteGanttTask,
  findGanttSection,
  findGanttTask,
  moveGanttSection,
  moveGanttTaskOrder,
  resolveGanttSchedule,
  updateGanttSection,
  updateGanttTask,
} from '@shared/mermaid/ganttOps';
import { serializeGantt } from '@shared/mermaid/ganttSerializer';
import {
  addSequenceMessage,
  deleteSequenceItem,
  deleteSequenceParticipant,
  findSequenceItem,
  findSequenceParticipant,
  moveSequenceItem,
  moveSequenceParticipant,
  updateSequenceItem,
  updateSequenceParticipant,
} from '@shared/mermaid/sequenceOps';
import { serializeSequence } from '@shared/mermaid/sequenceSerializer';
import {
  addOrgChartChild,
  addOrgChartSibling,
  deleteOrgChartNode,
  findOrgChartNode,
  isOrgChartDescendant,
  listAllOrgChartNodes,
  moveOrgChartNodeOrder,
  promoteOrgChartNode,
  reparentOrgChartNode,
  updateOrgChartNode,
} from '@shared/mermaid/orgchartOps';
import { serializeOrgChart } from '@shared/mermaid/orgchartSerializer';
import {
  addNetworkNode,
  deleteNetworkEdge,
  deleteNetworkNode,
  findNetworkEdge,
  findNetworkNode,
  updateNetworkEdge,
  updateNetworkNode,
} from '@shared/mermaid/networkOps';
import { serializeNetwork } from '@shared/mermaid/networkSerializer';
import {
  computeNetworkPositions,
  measureNewNetworkNode,
  pickOpenPositionNear,
} from '../utils/networkLayout';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { getDict } from '../i18n';
import { COLOR_SWATCHES } from '../themes/themes';

const GANTT_TAGS: Array<{ id: GanttTaskTag; zh: string; en: string }> = [
  { id: 'active', zh: '进行中', en: 'Active' },
  { id: 'done', zh: '已完成', en: 'Done' },
  { id: 'crit', zh: '关键路径', en: 'Critical' },
  { id: 'milestone', zh: '里程碑', en: 'Milestone' },
];

const SEQUENCE_ARROWS: Array<{ id: SequenceArrowType; zh: string; en: string }> = [
  { id: '->>', zh: '实线箭头 ->>', en: 'Solid Arrow ->>' },
  { id: '-->>', zh: '虚线回复 -->>', en: 'Dotted Reply -->>' },
  { id: '->', zh: '实线 ->', en: 'Solid Line ->' },
  { id: '-->', zh: '虚线 -->', en: 'Dotted Line -->' },
  { id: '-)', zh: '异步实线 -)', en: 'Async Solid -)' },
  { id: '--)', zh: '异步虚线 --)', en: 'Async Dotted --)' },
  { id: '-x', zh: '中断实线 -x', en: 'Cross Solid -x' },
  { id: '--x', zh: '中断虚线 --x', en: 'Cross Dotted --x' },
  { id: '<<->>', zh: '双向实线 <<->>', en: 'Bi-Solid <<->>' },
  { id: '<<-->>', zh: '双向虚线 <<-->>', en: 'Bi-Dotted <<-->>' },
];

export const ExtendedInspectors: React.FC = () => {
  const tab = useAppStore(getActiveTab);
  const lang = useAppStore((s) => s.lang);
  const fullText = useAppStore((s) => s.fullTextLabels);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setSelection = useAppStore((s) => s.setSelection);
  const dict = getDict(lang);

  // ================================================================
  // 1. Gantt Inspector (Task or Section)
  // ================================================================
  if (tab.detection.kind === 'gantt' && tab.ganttAst && tab.selectedNodeId) {
    const ast = tab.ganttAst;

    // 1a. Gantt Section Inspector
    if (tab.selectedNodeId.startsWith('gs_')) {
      const sec = findGanttSection(ast, tab.selectedNodeId);
      if (!sec) return null;

      return (
        <div className="absolute right-4 top-4 z-20 w-[264px] rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '阶段分组属性' : 'Gantt Section'}
            </span>
            <button
              type="button"
              onClick={() => setSelection({})}
              className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '阶段名称' : 'Section Title'}
              </label>
              <input
                type="text"
                value={sec.title}
                onChange={(e) => {
                  const next = updateGanttSection(ast, sec.uid, e.target.value);
                  updateActiveCode(serializeGantt(next), { pushHistory: false, selectNodeId: sec.uid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
              <button
                type="button"
                onClick={() => {
                  const { ast: next, newTaskUid } = addGanttTask(ast, {
                    label: lang === 'zh' ? '新任务' : 'New Task',
                    sectionId: sec.uid,
                  });
                  updateActiveCode(serializeGantt(next), {
                    selectNodeId: newTaskUid,
                    editingNodeId: newTaskUid,
                  });
                }}
                className="col-span-2 flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '在此阶段添加任务' : 'Add Task in Section'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, newSectionUid } = moveGanttSection(ast, sec.uid, 'up');
                  if (next !== ast) updateActiveCode(serializeGantt(next), { selectNodeId: newSectionUid });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                {dict.inspector.moveUp}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, newSectionUid } = moveGanttSection(ast, sec.uid, 'down');
                  if (next !== ast) updateActiveCode(serializeGantt(next), { selectNodeId: newSectionUid });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                {dict.inspector.moveDown}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = deleteGanttSection(ast, sec.uid);
                  updateActiveCode(serializeGantt(next), { clearSelection: true });
                }}
                className="col-span-2 flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {lang === 'zh' ? '删除阶段及任务' : 'Delete Section'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 1b. Gantt Task Inspector
    const task = findGanttTask(ast, tab.selectedNodeId);
    if (!task) return null;
    const schedule = resolveGanttSchedule(ast);
    const resolved = schedule.byUid.get(task.uid);
    const otherTasksWithId = ast.tasks.filter((t) => t.uid !== task.uid && Boolean(t.id));
    const isMilestone = task.tags.includes('milestone');

    const toggleTag = (tag: GanttTaskTag) => {
      const has = task.tags.includes(tag);
      const nextTags = has ? task.tags.filter((t) => t !== tag) : [...task.tags, tag];
      const nextDur =
        tag === 'milestone' && !has
          ? '0d'
          : tag === 'milestone' && has && task.duration === '0d'
            ? '3d'
            : task.duration;
      const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
        tags: nextTags,
        duration: nextDur,
      });
      updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
    };

    return (
      <div className="absolute right-4 top-4 z-20 max-h-[calc(100%-32px)] w-[272px] overflow-y-auto rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
            {lang === 'zh' ? '任务属性' : 'Gantt Task'}
          </span>
          <button
            type="button"
            onClick={() => setSelection({})}
            className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          {/* Task Label */}
          <div>
            <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '任务名称' : 'Task Name'}
            </label>
            <input
              type="text"
              value={task.label}
              onChange={(e) => {
                const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                  label: e.target.value,
                });
                updateActiveCode(serializeGantt(next), { pushHistory: false, selectNodeId: nextTaskUid });
              }}
              className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
            />
          </div>

          {/* Section & Task ID */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '所属阶段' : 'Section'}
              </label>
              <select
                value={task.sectionId ?? ''}
                onChange={(e) => {
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    sectionId: e.target.value || undefined,
                  });
                  updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                <option value="">{lang === 'zh' ? '无阶段' : 'None'}</option>
                {ast.sections.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '任务 ID' : 'Task ID'}
              </label>
              <input
                type="text"
                value={task.id ?? ''}
                placeholder="t1"
                onChange={(e) => {
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    id: e.target.value,
                  });
                  updateActiveCode(serializeGantt(next), { pushHistory: false, selectNodeId: nextTaskUid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 font-mono text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Tags */}
          <div>
            <label className="mb-1.5 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '任务状态标签' : 'Status Tags'}
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {GANTT_TAGS.map((tg) => {
                const active = task.tags.includes(tg.id);
                return (
                  <button
                    key={tg.id}
                    type="button"
                    onClick={() => toggleTag(tg.id)}
                    className={[
                      'rounded-lg border px-2 py-1 text-[11px] font-medium transition',
                      active
                        ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-sky-300'
                        : 'border-[var(--mm-border)] text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]',
                    ].join(' ')}
                  >
                    {lang === 'zh' ? tg.zh : tg.en}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Start Mode: Concrete Date vs After Dependency */}
          <div>
            <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '开始方式' : 'Start Mode'}
            </label>
            <div className="mb-2 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    startDate: resolved?.startIso ?? '2026-01-01',
                    afterId: undefined,
                  });
                  updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                }}
                className={[
                  'rounded-lg border py-1 text-[11px] font-medium',
                  !task.afterId
                    ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-sky-300'
                    : 'border-[var(--mm-border)] text-[var(--mm-text-muted)]',
                ].join(' ')}
              >
                {lang === 'zh' ? '指定日期' : 'Fixed Date'}
              </button>
              <button
                type="button"
                disabled={otherTasksWithId.length === 0}
                onClick={() => {
                  const fallbackDep = otherTasksWithId[0]?.id;
                  if (!fallbackDep) return;
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    afterId: fallbackDep,
                    startDate: undefined,
                  });
                  updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                }}
                className={[
                  'rounded-lg border py-1 text-[11px] font-medium disabled:opacity-40',
                  task.afterId
                    ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-sky-300'
                    : 'border-[var(--mm-border)] text-[var(--mm-text-muted)]',
                ].join(' ')}
              >
                {lang === 'zh' ? '紧接前置任务' : 'After Task'}
              </button>
            </div>

            {task.afterId ? (
              <select
                value={task.afterId}
                onChange={(e) => {
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    afterId: e.target.value,
                  });
                  updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                {otherTasksWithId.map((t) => (
                  <option key={t.uid} value={t.id}>
                    {t.label} ({t.id})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="date"
                value={task.startDate ?? resolved?.startIso ?? '2026-01-01'}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                    startDate: e.target.value,
                    afterId: undefined,
                  });
                  updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            )}
          </div>

          {/* Duration */}
          {!isMilestone && (
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '工期（如 5d / 2w）' : 'Duration (e.g. 5d / 2w)'}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={task.duration || `${resolved?.durationDays ?? 3}d`}
                  onChange={(e) => {
                    const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                      duration: e.target.value.trim(),
                      endDate: undefined,
                    });
                    updateActiveCode(serializeGantt(next), { pushHistory: false, selectNodeId: nextTaskUid });
                  }}
                  className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cur = Math.max(1, (resolved?.durationDays ?? 3) - 1);
                    const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                      duration: `${cur}d`,
                      endDate: undefined,
                    });
                    updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                  }}
                  className="rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-mono hover:bg-[var(--mm-surface-muted)]"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cur = (resolved?.durationDays ?? 3) + 1;
                    const { ast: next, nextTaskUid } = updateGanttTask(ast, task.uid, {
                      duration: `${cur}d`,
                      endDate: undefined,
                    });
                    updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
                  }}
                  className="rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-mono hover:bg-[var(--mm-surface-muted)]"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextTaskUid } = moveGanttTaskOrder(ast, task.uid, 'up');
                if (next !== ast) updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              {dict.inspector.moveUp}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextTaskUid } = moveGanttTaskOrder(ast, task.uid, 'down');
                if (next !== ast) updateActiveCode(serializeGantt(next), { selectNodeId: nextTaskUid });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {dict.inspector.moveDown}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, newTaskUid } = addGanttTask(ast, {
                  label: lang === 'zh' ? '新任务' : 'New Task',
                  afterTaskUid: task.uid,
                });
                updateActiveCode(serializeGantt(next), {
                  selectNodeId: newTaskUid,
                  editingNodeId: newTaskUid,
                });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
            >
              <Plus className="h-3.5 w-3.5" />
              {lang === 'zh' ? '下方新增' : 'Add Below'}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextSelectUid } = deleteGanttTask(ast, task.uid);
                updateActiveCode(serializeGantt(next), {
                  selectNodeId: nextSelectUid,
                  clearSelection: !nextSelectUid,
                });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {lang === 'zh' ? '删除任务' : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================================================================
  // 2. Sequence Diagram Inspector (Participant / Message / Note)
  // ================================================================
  if (tab.detection.kind === 'sequence' && tab.sequenceAst && tab.selectedNodeId) {
    const ast = tab.sequenceAst;

    // 2a. Participant Inspector
    if (tab.selectedNodeId.startsWith('sp_')) {
      const p = findSequenceParticipant(ast, tab.selectedNodeId);
      if (!p) return null;

      return (
        <div className="absolute right-4 top-4 z-20 w-[264px] rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '参与角色属性' : 'Participant'}
            </span>
            <button
              type="button"
              onClick={() => setSelection({})}
              className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '显示名称（Alias）' : 'Display Name'}
              </label>
              <input
                type="text"
                value={p.alias ?? p.id}
                onChange={(e) => {
                  const { ast: next, nextParticipantUid } = updateSequenceParticipant(ast, p.uid, {
                    alias: e.target.value,
                  });
                  updateActiveCode(serializeSequence(next), {
                    pushHistory: false,
                    selectNodeId: nextParticipantUid,
                  });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '标识符 ID' : 'Identifier'}
              </label>
              <input
                type="text"
                value={p.id}
                onChange={(e) => {
                  const { ast: next, nextParticipantUid } = updateSequenceParticipant(ast, p.uid, {
                    id: e.target.value,
                  });
                  updateActiveCode(serializeSequence(next), {
                    pushHistory: false,
                    selectNodeId: nextParticipantUid,
                  });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '角色类型' : 'Kind'}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['participant', 'actor'] as SequenceParticipantKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      const { ast: next, nextParticipantUid } = updateSequenceParticipant(ast, p.uid, {
                        kind: k,
                      });
                      updateActiveCode(serializeSequence(next), { selectNodeId: nextParticipantUid });
                    }}
                    className={[
                      'rounded-lg border py-1 text-[11px] font-medium',
                      p.kind === k
                        ? 'border-blue-500 bg-blue-500/12 text-blue-600 dark:text-sky-300'
                        : 'border-[var(--mm-border)] text-[var(--mm-text-muted)]',
                    ].join(' ')}
                  >
                    {k === 'participant'
                      ? lang === 'zh'
                        ? '系统 / 模块'
                        : 'Participant'
                      : lang === 'zh'
                        ? '人物 / 用户'
                        : 'Actor'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextParticipantUid } = moveSequenceParticipant(ast, p.uid, 'left');
                  if (next !== ast) {
                    updateActiveCode(serializeSequence(next), { selectNodeId: nextParticipantUid });
                  }
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {lang === 'zh' ? '左移' : 'Left'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextParticipantUid } = moveSequenceParticipant(ast, p.uid, 'right');
                  if (next !== ast) {
                    updateActiveCode(serializeSequence(next), { selectNodeId: nextParticipantUid });
                  }
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                {lang === 'zh' ? '右移' : 'Right'}
              </button>
              {ast.participants.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const { ast: next, nextSelectUid } = deleteSequenceParticipant(ast, p.uid);
                    updateActiveCode(serializeSequence(next), {
                      selectNodeId: nextSelectUid,
                      clearSelection: !nextSelectUid,
                    });
                  }}
                  className="col-span-2 flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '删除角色' : 'Delete Participant'}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 2b. Message / Note Inspector
    const item = findSequenceItem(ast, tab.selectedNodeId);
    if (!item || item.type === 'raw') return null;

    if (item.type === 'message') {
      return (
        <div className="absolute right-4 top-4 z-20 max-h-[calc(100%-32px)] w-[272px] overflow-y-auto rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '交互消息属性' : 'Message'}
            </span>
            <button
              type="button"
              onClick={() => setSelection({})}
              className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '消息内容' : 'Message Text'}
              </label>
              <input
                type="text"
                value={item.text}
                onChange={(e) => {
                  const next = updateSequenceItem(ast, item.uid, { text: e.target.value });
                  updateActiveCode(serializeSequence(next), { pushHistory: false, selectNodeId: item.uid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                  {lang === 'zh' ? '发送方' : 'From'}
                </label>
                <select
                  value={item.from}
                  onChange={(e) => {
                    const next = updateSequenceItem(ast, item.uid, { from: e.target.value });
                    updateActiveCode(serializeSequence(next), { selectNodeId: item.uid });
                  }}
                  className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 text-xs text-[var(--mm-text)] outline-none"
                >
                  {ast.participants.map((p) => (
                    <option key={p.uid} value={p.id}>
                      {p.alias || p.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                  {lang === 'zh' ? '接收方' : 'To'}
                </label>
                <select
                  value={item.to}
                  onChange={(e) => {
                    const next = updateSequenceItem(ast, item.uid, { to: e.target.value });
                    updateActiveCode(serializeSequence(next), { selectNodeId: item.uid });
                  }}
                  className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 text-xs text-[var(--mm-text)] outline-none"
                >
                  {ast.participants.map((p) => (
                    <option key={p.uid} value={p.id}>
                      {p.alias || p.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '箭头样式' : 'Arrow Type'}
              </label>
              <select
                value={item.arrow}
                onChange={(e) => {
                  const next = updateSequenceItem(ast, item.uid, {
                    arrow: e.target.value as SequenceArrowType,
                  });
                  updateActiveCode(serializeSequence(next), { selectNodeId: item.uid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                {SEQUENCE_ARROWS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {lang === 'zh' ? a.zh : a.en}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextItemUid } = moveSequenceItem(ast, item.uid, 'up');
                  if (next !== ast) updateActiveCode(serializeSequence(next), { selectNodeId: nextItemUid });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                {dict.inspector.moveUp}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextItemUid } = moveSequenceItem(ast, item.uid, 'down');
                  if (next !== ast) updateActiveCode(serializeSequence(next), { selectNodeId: nextItemUid });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                {dict.inspector.moveDown}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, newItemUid } = addSequenceMessage(ast, {
                    text: lang === 'zh' ? '新消息' : 'New message',
                    afterItemUid: item.uid,
                  });
                  updateActiveCode(serializeSequence(next), {
                    selectNodeId: newItemUid,
                    editingNodeId: newItemUid,
                  });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '下方新增' : 'Add Below'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextSelectUid } = deleteSequenceItem(ast, item.uid);
                  updateActiveCode(serializeSequence(next), {
                    selectNodeId: nextSelectUid,
                    clearSelection: !nextSelectUid,
                  });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {lang === 'zh' ? '删除消息' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 2c. Note Inspector
    return (
      <div className="absolute right-4 top-4 z-20 w-[264px] rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
            {lang === 'zh' ? '备注属性' : 'Sequence Note'}
          </span>
          <button
            type="button"
            onClick={() => setSelection({})}
            className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '备注内容' : 'Note Text'}
            </label>
            <input
              type="text"
              value={item.text}
              onChange={(e) => {
                const next = updateSequenceItem(ast, item.uid, { text: e.target.value });
                updateActiveCode(serializeSequence(next), { pushHistory: false, selectNodeId: item.uid });
              }}
              className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '位置' : 'Position'}
              </label>
              <select
                value={item.placement}
                onChange={(e) => {
                  const next = updateSequenceItem(ast, item.uid, {
                    placement: e.target.value as SequenceNotePlacement,
                  });
                  updateActiveCode(serializeSequence(next), { selectNodeId: item.uid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                <option value="right of">{lang === 'zh' ? '角色右侧' : 'Right of'}</option>
                <option value="left of">{lang === 'zh' ? '角色左侧' : 'Left of'}</option>
                <option value="over">{lang === 'zh' ? '覆盖角色' : 'Over'}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '关联角色' : 'Actor'}
              </label>
              <select
                value={item.actors[0] ?? ''}
                onChange={(e) => {
                  const next = updateSequenceItem(ast, item.uid, { actors: [e.target.value] });
                  updateActiveCode(serializeSequence(next), { selectNodeId: item.uid });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                {ast.participants.map((p) => (
                  <option key={p.uid} value={p.id}>
                    {p.alias || p.id}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextItemUid } = moveSequenceItem(ast, item.uid, 'up');
                if (next !== ast) updateActiveCode(serializeSequence(next), { selectNodeId: nextItemUid });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              {dict.inspector.moveUp}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextItemUid } = moveSequenceItem(ast, item.uid, 'down');
                if (next !== ast) updateActiveCode(serializeSequence(next), { selectNodeId: nextItemUid });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {dict.inspector.moveDown}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, nextSelectUid } = deleteSequenceItem(ast, item.uid);
                updateActiveCode(serializeSequence(next), {
                  selectNodeId: nextSelectUid,
                  clearSelection: !nextSelectUid,
                });
              }}
              className="col-span-2 flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {lang === 'zh' ? '删除备注' : 'Delete Note'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================================================================
  // 3. Org Chart Member Inspector
  // ================================================================
  if (tab.detection.kind === 'orgchart' && tab.orgchartAst && tab.selectedNodeId) {
    const ast = tab.orgchartAst;
    const found = findOrgChartNode(ast.root, tab.selectedNodeId);
    if (!found) return null;

    const { node, parent } = found;
    const isRoot = !parent;
    const allNodes = listAllOrgChartNodes(ast.root);
    const validManagers = allNodes.filter(
      (n) => n.id !== node.id && !isOrgChartDescendant(node, n.id),
    );

    const applyStyle = (patch: NodeVisualStyle | undefined) => {
      const next = updateOrgChartNode(ast, node.id, { style: patch });
      updateActiveCode(serializeOrgChart(next), { selectNodeId: node.id });
    };

    return (
      <div className="absolute right-4 top-4 z-20 max-h-[calc(100%-32px)] w-[268px] overflow-y-auto rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
            {lang === 'zh' ? '组织成员属性' : 'Org Role Properties'}
          </span>
          <button
            type="button"
            onClick={() => setSelection({})}
            className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          {/* Name */}
          <div>
            <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '名称 / 姓名' : 'Name / Dept'}
            </label>
            <input
              type="text"
              value={node.name}
              onChange={(e) => {
                const next = updateOrgChartNode(ast, node.id, { name: e.target.value });
                updateActiveCode(serializeOrgChart(next), { pushHistory: false, selectNodeId: node.id });
              }}
              className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
            />
          </div>

          {/* Role / Subtitle */}
          <div>
            <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '职位 / 副标题' : 'Role / Title'}
            </label>
            <input
              type="text"
              value={node.role ?? ''}
              placeholder={lang === 'zh' ? '如：技术副总裁 / 部门负责人' : 'e.g. VP of Engineering'}
              onChange={(e) => {
                const next = updateOrgChartNode(ast, node.id, { role: e.target.value });
                updateActiveCode(serializeOrgChart(next), { pushHistory: false, selectNodeId: node.id });
              }}
              className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
            />
          </div>

          {/* Manager reassignment */}
          {!isRoot && (
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '上级汇报对象' : 'Reports To'}
              </label>
              <select
                value={parent.id}
                onChange={(e) => {
                  const next = reparentOrgChartNode(ast, node.id, e.target.value);
                  if (next !== ast) {
                    updateActiveCode(serializeOrgChart(next), {
                      selectNodeId: node.id,
                      expandUid: e.target.value,
                    });
                  }
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none"
              >
                {validManagers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.role ? ` (${m.role})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Colors */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-medium text-[var(--mm-text-muted)]">
                {dict.inspector.colors}
              </label>
              {node.style && (
                <button
                  type="button"
                  onClick={() => applyStyle(undefined)}
                  className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline dark:text-sky-400"
                >
                  <RotateCcw className="h-3 w-3" />
                  {dict.inspector.resetStyle}
                </button>
              )}
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.name}
                  type="button"
                  title={sw.name}
                  onClick={() =>
                    applyStyle({ fill: sw.fill, stroke: sw.stroke, color: sw.color })
                  }
                  style={{ backgroundColor: sw.fill, borderColor: sw.stroke }}
                  className="h-5 w-5 rounded-md border-2 transition hover:scale-110"
                />
              ))}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
            <button
              type="button"
              onClick={() => {
                const { ast: next, newNodeId } = addOrgChartChild(
                  ast,
                  node.id,
                  lang === 'zh' ? '新成员' : 'New Member',
                  lang === 'zh' ? '职位' : 'Title',
                );
                updateActiveCode(serializeOrgChart(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                  expandUid: node.id,
                });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
            >
              <CornerDownRight className="h-3.5 w-3.5" />
              {lang === 'zh' ? '添加下级' : 'Add Report'}
            </button>
            <button
              type="button"
              onClick={() => {
                const { ast: next, newNodeId } = addOrgChartSibling(
                  ast,
                  node.id,
                  lang === 'zh' ? '新成员' : 'New Member',
                  lang === 'zh' ? '职位' : 'Title',
                );
                updateActiveCode(serializeOrgChart(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                });
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
            >
              <Plus className="h-3.5 w-3.5" />
              {lang === 'zh' ? '添加同级' : 'Add Peer'}
            </button>

            {!isRoot && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = moveOrgChartNodeOrder(ast, node.id, 'prev');
                    if (next !== ast) updateActiveCode(serializeOrgChart(next), { selectNodeId: node.id });
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '前移排序' : 'Move Prev'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = moveOrgChartNodeOrder(ast, node.id, 'next');
                    if (next !== ast) updateActiveCode(serializeOrgChart(next), { selectNodeId: node.id });
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '后移排序' : 'Move Next'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = promoteOrgChartNode(ast, node.id);
                    if (next !== ast) updateActiveCode(serializeOrgChart(next), { selectNodeId: node.id });
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 hover:bg-[var(--mm-surface-muted)]"
                >
                  <MoveUpLeft className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '上移层级' : 'Promote'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { ast: next, nextSelectId } = deleteOrgChartNode(ast, node.id);
                    updateActiveCode(serializeOrgChart(next), { selectNodeId: nextSelectId });
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '删除成员' : 'Delete'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ================================================================
  // 4. Network / Concept Graph Inspector (Node or Edge)
  // ================================================================
  if (tab.detection.kind === 'network' && tab.networkAst) {
    const ast = tab.networkAst;

    // 4a. Network Node Inspector
    if (tab.selectedNodeId) {
      const node = findNetworkNode(ast, tab.selectedNodeId);
      if (!node) return null;

      const applyStyle = (patch: NodeVisualStyle | undefined) => {
        const next = updateNetworkNode(ast, node.id, { style: patch });
        updateActiveCode(serializeNetwork(next), { selectNodeId: node.id });
      };

      const sizeOptions: Array<{ id: NetworkNodeSize; zh: string; en: string }> = [
        { id: 'sm', zh: '小 (S)', en: 'Small' },
        { id: 'md', zh: '中 (M)', en: 'Medium' },
        { id: 'lg', zh: '大 (L)', en: 'Large' },
      ];

      const shapeOptions: Array<{ id: NetworkNodeShape; zh: string; en: string }> = [
        { id: 'circle', zh: '圆形', en: 'Circle' },
        { id: 'oval', zh: '椭圆', en: 'Oval' },
        { id: 'rounded', zh: '圆角', en: 'Rounded' },
        { id: 'rect', zh: '矩形', en: 'Rect' },
      ];

      return (
        <div className="absolute right-4 top-4 z-20 w-[264px] rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '网络节点属性' : 'Network Node'}
            </span>
            <button
              type="button"
              onClick={() => setSelection({})}
              className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {dict.inspector.label}
              </label>
              <input
                type="text"
                value={node.label}
                onChange={(e) => {
                  const next = updateNetworkNode(ast, node.id, { label: e.target.value });
                  updateActiveCode(serializeNetwork(next), { pushHistory: false, selectNodeId: node.id });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '节点大小' : 'Node Size'}
              </label>
              <div className="grid grid-cols-3 gap-1">
                {sizeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const next = updateNetworkNode(ast, node.id, { size: opt.id });
                      updateActiveCode(serializeNetwork(next), { selectNodeId: node.id });
                    }}
                    className={[
                      'rounded-lg border px-2 py-1 text-[11px] font-medium transition',
                      node.size === opt.id
                        ? 'border-sky-500 bg-sky-500/12 text-sky-600 dark:text-sky-400'
                        : 'border-[var(--mm-border)] text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]',
                    ].join(' ')}
                  >
                    {lang === 'zh' ? opt.zh : opt.en}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {dict.inspector.shape}
              </label>
              <div className="grid grid-cols-2 gap-1">
                {shapeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const next = updateNetworkNode(ast, node.id, { shape: opt.id });
                      updateActiveCode(serializeNetwork(next), { selectNodeId: node.id });
                    }}
                    className={[
                      'rounded-lg border px-2 py-1 text-[11px] font-medium transition',
                      node.shape === opt.id
                        ? 'border-sky-500 bg-sky-500/12 text-sky-600 dark:text-sky-400'
                        : 'border-[var(--mm-border)] text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]',
                    ].join(' ')}
                  >
                    {lang === 'zh' ? opt.zh : opt.en}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-medium text-[var(--mm-text-muted)]">
                  {dict.inspector.colors}
                </label>
                {node.style && (
                  <button
                    type="button"
                    onClick={() => applyStyle(undefined)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--mm-text-muted)] hover:text-[var(--mm-text)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {dict.inspector.resetStyle}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.name}
                    type="button"
                    title={sw.name}
                    onClick={() =>
                      applyStyle({ fill: sw.fill, stroke: sw.stroke, color: sw.color })
                    }
                    style={{ backgroundColor: sw.fill, borderColor: sw.stroke }}
                    className="h-6 w-full rounded-md border-2 transition hover:scale-105"
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--mm-border)] pt-2.5">
              <button
                type="button"
                onClick={() => {
                  const label = lang === 'zh' ? '新概念' : 'New Idea';
                  const positions = computeNetworkPositions(ast, false, fullText);
                  const pos = pickOpenPositionNear(
                    ast,
                    node.id,
                    positions,
                    measureNewNetworkNode(label, fullText),
                    fullText,
                  );
                  const { ast: next, newNodeId } = addNetworkNode(ast, {
                    label,
                    position: pos,
                    connectFromId: node.id,
                    edgeStyle: 'line',
                  });
                  updateActiveCode(serializeNetwork(next), {
                    selectNodeId: newNodeId,
                    editingNodeId: newNodeId,
                  });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--mm-border)] px-2 py-1.5 font-medium hover:bg-[var(--mm-surface-muted)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '关联节点' : 'Link Node'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const { ast: next, nextSelectId } = deleteNetworkNode(ast, node.id);
                  updateActiveCode(serializeNetwork(next), {
                    selectNodeId: nextSelectId,
                    clearSelection: !nextSelectId,
                  });
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {dict.inspector.deleteNode}
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 4b. Network Edge Inspector
    if (tab.selectedEdgeId) {
      const edge = findNetworkEdge(ast, tab.selectedEdgeId);
      if (!edge) return null;

      const lineStyles: Array<{ id: NetworkEdgeStyle; zh: string; en: string }> = [
        { id: 'line', zh: '实线 ---', en: 'Solid ---' },
        { id: 'dotted-line', zh: '虚线 -.-', en: 'Dashed -.-' },
        { id: 'thick-line', zh: '粗线 ===', en: 'Thick ===' },
      ];

      return (
        <div className="absolute right-4 top-4 z-20 w-[264px] rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-text-muted)]">
              {lang === 'zh' ? '连线属性' : 'Link Properties'}
            </span>
            <button
              type="button"
              onClick={() => setSelection({})}
              className="rounded-lg p-1 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '连线文字标注' : 'Edge Label'}
              </label>
              <input
                type="text"
                value={edge.label ?? ''}
                placeholder={lang === 'zh' ? '双击连线或在此输入说明...' : 'Relationship label...'}
                onChange={(e) => {
                  const next = updateNetworkEdge(ast, edge.id, { label: e.target.value });
                  updateActiveCode(serializeNetwork(next), { pushHistory: false });
                }}
                className="w-full rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-2.5 py-1.5 text-xs text-[var(--mm-text)] outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--mm-text-muted)]">
                {lang === 'zh' ? '线条样式' : 'Line Style'}
              </label>
              <div className="grid grid-cols-3 gap-1">
                {lineStyles.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      const next = updateNetworkEdge(ast, edge.id, { edgeStyle: st.id });
                      updateActiveCode(serializeNetwork(next));
                    }}
                    className={[
                      'rounded-lg border px-1.5 py-1 text-[11px] font-medium transition',
                      edge.edgeStyle === st.id
                        ? 'border-sky-500 bg-sky-500/12 text-sky-600 dark:text-sky-400'
                        : 'border-[var(--mm-border)] text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)]',
                    ].join(' ')}
                  >
                    {lang === 'zh' ? st.zh : st.en}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-medium text-[var(--mm-text-muted)]">
                  {lang === 'zh' ? '连线颜色' : 'Line Color'}
                </label>
                {edge.color && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = updateNetworkEdge(ast, edge.id, { color: undefined });
                      updateActiveCode(serializeNetwork(next));
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--mm-text-muted)] hover:text-[var(--mm-text)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {dict.inspector.resetStyle}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.name}
                    type="button"
                    title={sw.name}
                    onClick={() => {
                      const next = updateNetworkEdge(ast, edge.id, { color: sw.stroke });
                      updateActiveCode(serializeNetwork(next));
                    }}
                    style={{ backgroundColor: sw.stroke, borderColor: sw.stroke }}
                    className="h-5 w-full rounded-md border transition hover:scale-105"
                  />
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = deleteNetworkEdge(ast, edge.id);
                updateActiveCode(serializeNetwork(next), { clearSelection: true });
              }}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {dict.inspector.deleteEdge}
            </button>
          </div>
        </div>
      );
    }
  }

  return null;
};
