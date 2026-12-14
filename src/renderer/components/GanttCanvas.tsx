import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Diamond,
  FolderPlus,
  Maximize2,
  Plus,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GanttAST, GanttSection, GanttTask } from '@shared/types';
import {
  addDaysIso,
  addGanttSection,
  addGanttTask,
  deleteGanttSection,
  deleteGanttTask,
  diffDays,
  formatIsoDate,
  resolveGanttSchedule,
  updateGanttMeta,
  updateGanttSection,
  updateGanttTask,
  type ResolvedGanttTask,
} from '@shared/mermaid/ganttOps';
import { serializeGantt } from '@shared/mermaid/ganttSerializer';
import type { DiagramTheme } from '../themes/themes';
import { useAppStore } from '../store/useAppStore';
import { useCanvasPanZoom } from '../utils/useCanvasPanZoom';
import { estimateTextWidth, estimateWrappedLines } from '../utils/layout';
import { useCenterOnSearchFocusElement } from '../utils/useSearchFocus';

interface GanttCanvasProps {
  ast: GanttAST;
  theme: DiagramTheme;
  selectedNodeId?: string;
  editingNodeId?: string;
  searchQuery: string;
  fitViewTrigger: number;
}

type DragState =
  | {
      kind: 'move';
      taskUid: string;
      origStartIso: string;
      startClientX: number;
      deltaDays: number;
    }
  | {
      kind: 'resize';
      taskUid: string;
      origDurationDays: number;
      startClientX: number;
      deltaDays: number;
    };

type RowEntry =
  | { type: 'section'; section: GanttSection; rowIndex: number; height: number }
  | {
      type: 'task';
      task: GanttTask;
      resolved: ResolvedGanttTask;
      rowIndex: number;
      sectionIdx: number;
      height: number;
    };

const LEFT_COL_WIDTH = 248;
const ROW_HEIGHT = 40;
const SECTION_HEIGHT = 34;
/** `text-xs` line height */
const TEXT_LINE_H = 16;
/** Room left for a label in the left column beside the add button / status dot and duration */
const SECTION_TEXT_W = 192;
const TASK_TEXT_W = 172;

function wrappedLines(text: string, boxW: number): number {
  return estimateWrappedLines(estimateTextWidth(text, 12), boxW);
}

/** Whether a task label (plus the duration badge on wide bars) is too long to fit inside its bar */
function barLabelOverflows(label: string, widthPx: number): boolean {
  return estimateTextWidth(label, 11) + 16 + (widthPx > 66 ? 30 : 0) > widthPx;
}

export const GanttCanvas: React.FC<GanttCanvasProps> = ({
  ast,
  theme,
  selectedNodeId,
  editingNodeId,
  searchQuery,
  fitViewTrigger,
}) => {
  const lang = useAppStore((s) => s.lang);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setSelection = useAppStore((s) => s.setSelection);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const fullText = useAppStore((s) => s.fullTextLabels);

  const dayWidth = 34;
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(ast.title);
  const [inlineDraft, setInlineDraft] = useState('');
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const {
    zoom,
    offset,
    isPanning,
    handlePanMouseDown,
    zoomIn,
    zoomOut,
    fitToViewport,
    consumeJustPanned,
    centerOnElement,
  } = useCanvasPanZoom({
    viewportRef: containerRef,
    contentRef,
    fitViewTrigger,
  });

  useCenterOnSearchFocusElement(contentRef, centerOnElement);

  useEffect(() => {
    setTitleDraft(ast.title);
  }, [ast.title]);

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  // Sync inline edit draft when editingNodeId changes
  useEffect(() => {
    if (!editingNodeId) return;
    const task = ast.tasks.find((t) => t.uid === editingNodeId);
    if (task) {
      setInlineDraft(task.label);
    } else {
      const sec = ast.sections.find((s) => s.uid === editingNodeId);
      if (sec) setInlineDraft(sec.title);
    }
    requestAnimationFrame(() => {
      inlineInputRef.current?.focus();
      inlineInputRef.current?.select();
    });
  }, [editingNodeId, ast.tasks, ast.sections]);

  const schedule = useMemo(() => resolveGanttSchedule(ast), [ast]);
  const q = searchQuery.trim().toLowerCase();

  // Build visual row sequence matching serializer order
  const rows = useMemo(() => {
    const out: RowEntry[] = [];
    let rowIdx = 0;
    // Rows only grow past their compact height when full-text mode wraps a long label
    const sectionHeight = (title: string) =>
      fullText ? Math.max(SECTION_HEIGHT, wrappedLines(title, SECTION_TEXT_W) * TEXT_LINE_H + 14) : SECTION_HEIGHT;
    const taskHeight = (label: string) =>
      fullText ? Math.max(ROW_HEIGHT, wrappedLines(label, TASK_TEXT_W) * TEXT_LINE_H + 16) : ROW_HEIGHT;

    // Unsectioned tasks first
    for (const task of ast.tasks) {
      if (!task.sectionId) {
        const resolved = schedule.byUid.get(task.uid);
        if (resolved) {
          out.push({
            type: 'task',
            task,
            resolved,
            rowIndex: rowIdx++,
            sectionIdx: 0,
            height: taskHeight(task.label),
          });
        }
      }
    }

    ast.sections.forEach((section, secIdx) => {
      out.push({ type: 'section', section, rowIndex: rowIdx++, height: sectionHeight(section.title) });
      for (const task of ast.tasks) {
        if (task.sectionId === section.uid) {
          const resolved = schedule.byUid.get(task.uid);
          if (resolved) {
            out.push({
              type: 'task',
              task,
              resolved,
              rowIndex: rowIdx++,
              sectionIdx: secIdx,
              height: taskHeight(task.label),
            });
          }
        }
      }
    });

    return out;
  }, [ast.sections, ast.tasks, schedule, fullText]);

  // Compute cumulative Y center for each task uid (for dependency arrows)
  const taskYCenters = useMemo(() => {
    const map = new Map<string, number>();
    let y = 0;
    for (const r of rows) {
      if (r.type === 'task') map.set(r.task.uid, y + r.height / 2);
      y += r.height;
    }
    return { map, totalHeight: Math.max(120, y) };
  }, [rows]);

  // Global mouse drag handling for moving / resizing bars
  useEffect(() => {
    if (!dragState) return;

    const onMove = (e: MouseEvent) => {
      const dx = (e.clientX - dragState.startClientX) / zoom;
      const deltaDays = Math.round(dx / dayWidth);
      setDragState((prev) => (prev ? { ...prev, deltaDays } : null));
    };

    const onUp = () => {
      setDragState((current) => {
        if (current && current.deltaDays !== 0) {
          if (current.kind === 'move') {
            const nextStart = addDaysIso(current.origStartIso, current.deltaDays);
            const { ast: nextAst, nextTaskUid } = updateGanttTask(ast, current.taskUid, {
              startDate: nextStart,
              afterId: undefined,
            });
            updateActiveCode(serializeGantt(nextAst), { selectNodeId: nextTaskUid });
          } else {
            const nextDur = Math.max(1, current.origDurationDays + current.deltaDays);
            const { ast: nextAst, nextTaskUid } = updateGanttTask(ast, current.taskUid, {
              duration: `${nextDur}d`,
              endDate: undefined,
            });
            updateActiveCode(serializeGantt(nextAst), { selectNodeId: nextTaskUid });
          }
        }
        return null;
      });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragState !== null, dayWidth, zoom, ast, updateActiveCode]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('.cm-editor'))
      ) {
        return;
      }
      if (editingNodeId || editingTitle) return;

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const isSection = selectedNodeId?.startsWith('gs_');
        const { ast: nextAst, newTaskUid } = addGanttTask(ast, {
          label: lang === 'zh' ? '新任务' : 'New Task',
          sectionId: isSection ? selectedNodeId : undefined,
          afterTaskUid: !isSection ? selectedNodeId : undefined,
        });
        updateActiveCode(serializeGantt(nextAst), {
          selectNodeId: newTaskUid,
          editingNodeId: newTaskUid,
        });
        return;
      }

      if (e.key === 'F2' && selectedNodeId) {
        e.preventDefault();
        setEditingNodeId(selectedNodeId);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        e.preventDefault();
        if (selectedNodeId.startsWith('gs_')) {
          const nextAst = deleteGanttSection(ast, selectedNodeId);
          updateActiveCode(serializeGantt(nextAst), { clearSelection: true });
        } else {
          const { ast: nextAst, nextSelectUid } = deleteGanttTask(ast, selectedNodeId);
          updateActiveCode(serializeGantt(nextAst), {
            selectNodeId: nextSelectUid,
            clearSelection: !nextSelectUid,
          });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ast, selectedNodeId, editingNodeId, editingTitle, lang, updateActiveCode, setEditingNodeId]);

  const commitInlineEdit = () => {
    if (!editingNodeId) return;
    const trimmed = inlineDraft.trim();
    if (editingNodeId.startsWith('gs_')) {
      const sec = ast.sections.find((s) => s.uid === editingNodeId);
      if (sec && trimmed && trimmed !== sec.title) {
        const nextAst = updateGanttSection(ast, editingNodeId, trimmed);
        updateActiveCode(serializeGantt(nextAst), { selectNodeId: editingNodeId });
      } else {
        setEditingNodeId(undefined);
      }
    } else {
      const task = ast.tasks.find((t) => t.uid === editingNodeId);
      if (task && trimmed && trimmed !== task.label) {
        const { ast: nextAst, nextTaskUid } = updateGanttTask(ast, editingNodeId, {
          label: trimmed,
        });
        updateActiveCode(serializeGantt(nextAst), { selectNodeId: nextTaskUid });
      } else {
        setEditingNodeId(undefined);
      }
    }
  };

  const commitTitleEdit = () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed !== ast.title) {
      const nextAst = updateGanttMeta(ast, { title: trimmed });
      updateActiveCode(serializeGantt(nextAst));
    }
  };

  const daysWidth = schedule.totalDays * dayWidth;
  // In full-text mode a label too long for its bar is drawn just past the bar's end
  const timelineWidth = useMemo(() => {
    if (!fullText) return daysWidth;
    let right = daysWidth;
    for (const row of rows) {
      if (row.type !== 'task' || row.resolved.isMilestone) continue;
      const left = diffDays(schedule.minMs, row.resolved.startMs) * dayWidth;
      const width = Math.max(dayWidth * 0.75, row.resolved.durationDays * dayWidth);
      if (barLabelOverflows(row.task.label, width)) {
        right = Math.max(right, left + width + 6 + estimateTextWidth(row.task.label, 11) + 16);
      }
    }
    return Math.ceil(right);
  }, [fullText, daysWidth, rows, schedule.minMs, dayWidth]);
  const dayTicks = useMemo(() => {
    const list: Array<{ dayIdx: number; iso: string; shortLabel: string; isWeekend: boolean }> = [];
    const msPerDay = 24 * 60 * 60 * 1000;
    for (let d = 0; d < schedule.totalDays; d++) {
      const ms = schedule.minMs + d * msPerDay;
      const dt = new Date(ms);
      const dow = dt.getUTCDay();
      const iso = formatIsoDate(ms);
      const shortLabel = `${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${String(
        dt.getUTCDate(),
      ).padStart(2, '0')}`;
      list.push({ dayIdx: d, iso, shortLabel, isWeekend: dow === 0 || dow === 6 });
    }
    return list;
  }, [schedule.minMs, schedule.totalDays]);

  const labelEvery = dayWidth < 26 ? 3 : dayWidth < 40 ? 2 : 1;

  const getBarColors = (task: GanttTask, sectionIdx: number) => {
    if (task.tags.includes('crit')) {
      return { bg: '#ef4444', border: '#dc2626', text: '#ffffff' };
    }
    if (task.tags.includes('done')) {
      return { bg: '#10b981', border: '#059669', text: '#ffffff' };
    }
    if (task.tags.includes('active')) {
      return { bg: '#2563eb', border: '#1d4ed8', text: '#ffffff' };
    }
    const palette = theme.branchPalette[sectionIdx % theme.branchPalette.length];
    return {
      bg: theme.isDarkCanvas ? palette.fill : palette.stroke,
      border: palette.stroke,
      text: theme.isDarkCanvas ? palette.text : '#ffffff',
    };
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseDown={handlePanMouseDown}
      onClick={() => {
        if (consumeJustPanned()) return;
        setSelection({});
        setEditingNodeId(undefined);
      }}
      style={{
        backgroundColor: theme.canvasBg,
        backgroundImage: `radial-gradient(${theme.dotColor} 1.2px, transparent 1.2px)`,
        backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
        backgroundPosition: `${offset.x}px ${offset.y}px`,
      }}
      className={[
        'relative h-full w-full overflow-hidden outline-none select-none',
        isPanning ? 'cursor-grabbing' : 'cursor-grab',
      ].join(' ')}
    >
      <div
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        className="inline-block will-change-transform"
      >
        <div
          ref={contentRef}
          data-mermind-export="visual-canvas"
          onClick={(e) => {
            if (consumeJustPanned()) return;
            e.stopPropagation();
          }}
          className="overflow-hidden rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-sm"
        >
          {/* Gantt Header Title Bar */}
          <div className="flex items-center justify-between border-b border-[var(--mm-border)] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <Calendar className="h-4 w-4 text-blue-500" />
              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitleEdit}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitTitleEdit();
                    else if (e.key === 'Escape') {
                      setTitleDraft(ast.title);
                      setEditingTitle(false);
                    }
                  }}
                  className="rounded-md border border-sky-500 bg-[var(--mm-bg)] px-2 py-0.5 text-sm font-semibold text-[var(--mm-text)] outline-none"
                />
              ) : (
                <h2
                  onClick={() => setEditingTitle(true)}
                  title={lang === 'zh' ? '点击编辑甘特图标题' : 'Click to edit chart title'}
                  className="cursor-text rounded px-1 py-0.5 text-sm font-semibold text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]"
                >
                  {ast.title || (lang === 'zh' ? '未命名甘特图' : 'Untitled Gantt Chart')}
                </h2>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--mm-text-muted)]">
              <span>{lang === 'zh' ? '拖动任务条调整开始时间 · 拖右边缘调整工期' : 'Drag bars to move · Drag right edge to resize'}</span>
            </div>
          </div>

          {/* Grid Body */}
          <div className="flex">
            {/* Left Task & Section List Column */}
            <div
              style={{ width: LEFT_COL_WIDTH }}
              className="shrink-0 border-r border-[var(--mm-border)] bg-[var(--mm-surface)]"
            >
              {/* Axis header spacer */}
              <div className="flex h-9 items-center justify-between border-b border-[var(--mm-border)] bg-[var(--mm-surface-muted)]/60 px-3 text-[11px] font-semibold text-[var(--mm-text-muted)]">
                <span>{lang === 'zh' ? '阶段 / 任务' : 'Section / Task'}</span>
                <span>{lang === 'zh' ? '工期' : 'Dur.'}</span>
              </div>

              {rows.map((row) => {
                if (row.type === 'section') {
                  const sec = row.section;
                  const selected = selectedNodeId === sec.uid;
                  const editing = editingNodeId === sec.uid;
                  const isMatch = q.length > 0 && sec.title.toLowerCase().includes(q);
                  return (
                    <div
                      key={sec.uid}
                      data-search-id={sec.uid}
                      style={{ height: row.height }}
                      onClick={() => setSelection({ nodeId: sec.uid })}
                      onDoubleClick={() => setEditingNodeId(sec.uid)}
                      className={[
                        'group flex cursor-pointer items-center justify-between border-b border-[var(--mm-border)] bg-[var(--mm-surface-muted)]/55 px-3 text-xs font-semibold text-[var(--mm-text)] transition',
                        selected ? 'ring-2 ring-inset ring-sky-500' : 'hover:bg-[var(--mm-surface-muted)]',
                        isMatch ? 'bg-amber-400/15' : '',
                      ].join(' ')}
                    >
                      {editing ? (
                        <input
                          ref={inlineInputRef}
                          value={inlineDraft}
                          onChange={(e) => setInlineDraft(e.target.value)}
                          onBlur={commitInlineEdit}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              commitInlineEdit();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingNodeId(undefined);
                            }
                          }}
                          className="w-full rounded border border-sky-500 bg-[var(--mm-bg)] px-1.5 py-0.5 text-xs font-semibold outline-none"
                        />
                      ) : (
                        <span className={fullText ? 'whitespace-normal break-words [overflow-wrap:anywhere]' : 'truncate'}>
                          {sec.title}
                        </span>
                      )}
                      <button
                        type="button"
                        title={lang === 'zh' ? '在此阶段添加任务' : 'Add task in section'}
                        onClick={(e) => {
                          e.stopPropagation();
                          const { ast: nextAst, newTaskUid } = addGanttTask(ast, {
                            label: lang === 'zh' ? '新任务' : 'New Task',
                            sectionId: sec.uid,
                          });
                          updateActiveCode(serializeGantt(nextAst), {
                            selectNodeId: newTaskUid,
                            editingNodeId: newTaskUid,
                          });
                        }}
                        className="ml-1 shrink-0 rounded p-0.5 text-[var(--mm-text-muted)] opacity-0 transition hover:bg-[var(--mm-bg)] hover:text-blue-600 group-hover:opacity-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                }

                const { task, resolved } = row;
                const selected = selectedNodeId === task.uid;
                const editing = editingNodeId === task.uid;
                const isMatch = q.length > 0 && task.label.toLowerCase().includes(q);
                return (
                  <div
                    key={task.uid}
                    data-search-id={task.uid}
                    style={{ height: row.height }}
                    onClick={() => setSelection({ nodeId: task.uid })}
                    onDoubleClick={() => setEditingNodeId(task.uid)}
                    className={[
                      'flex cursor-pointer items-center justify-between gap-2 border-b border-[var(--mm-border)]/70 px-3 text-xs transition',
                      selected
                        ? 'bg-sky-500/10 text-[var(--mm-text)] ring-2 ring-inset ring-sky-500'
                        : 'text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]/40',
                      isMatch ? 'bg-amber-400/15' : '',
                    ].join(' ')}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {resolved.isMilestone ? (
                        <Diamond className="h-3 w-3 shrink-0 fill-amber-500 text-amber-600" />
                      ) : (
                        <span
                          className={[
                            'h-2 w-2 shrink-0 rounded-full',
                            task.tags.includes('crit')
                              ? 'bg-rose-500'
                              : task.tags.includes('done')
                                ? 'bg-emerald-500'
                                : task.tags.includes('active')
                                  ? 'bg-blue-500'
                                  : 'bg-slate-400',
                          ].join(' ')}
                        />
                      )}
                      {editing ? (
                        <input
                          ref={inlineInputRef}
                          value={inlineDraft}
                          onChange={(e) => setInlineDraft(e.target.value)}
                          onBlur={commitInlineEdit}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              commitInlineEdit();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingNodeId(undefined);
                            }
                          }}
                          className="w-full rounded border border-sky-500 bg-[var(--mm-bg)] px-1.5 py-0.5 text-xs outline-none"
                        />
                      ) : (
                        <span
                          className={[
                            'font-medium',
                            fullText ? 'whitespace-normal break-words [overflow-wrap:anywhere]' : 'truncate',
                          ].join(' ')}
                        >
                          {task.label}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-[var(--mm-text-muted)]">
                      {resolved.isMilestone ? '◆' : `${resolved.durationDays}d`}
                    </span>
                  </div>
                );
              })}

              {/* Quick bottom add row */}
              <div className="flex items-center gap-1.5 px-2.5 py-2">
                <button
                  type="button"
                  onClick={() => {
                    const { ast: nextAst, newTaskUid } = addGanttTask(ast, {
                      label: lang === 'zh' ? '新任务' : 'New Task',
                    });
                    updateActiveCode(serializeGantt(nextAst), {
                      selectNodeId: newTaskUid,
                      editingNodeId: newTaskUid,
                    });
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--mm-border)] py-1 text-[11px] font-medium text-[var(--mm-text-muted)] transition hover:border-blue-500 hover:text-blue-600"
                >
                  <Plus className="h-3 w-3" />
                  {lang === 'zh' ? '添加任务' : 'Add Task'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { ast: nextAst, newSectionUid } = addGanttSection(
                      ast,
                      lang === 'zh' ? `阶段 ${ast.sections.length + 1}` : `Phase ${ast.sections.length + 1}`,
                    );
                    updateActiveCode(serializeGantt(nextAst), {
                      selectNodeId: newSectionUid,
                      editingNodeId: newSectionUid,
                    });
                  }}
                  title={lang === 'zh' ? '添加阶段分组' : 'Add Section'}
                  className="inline-flex items-center justify-center rounded-lg border border-dashed border-[var(--mm-border)] px-2 py-1 text-[11px] text-[var(--mm-text-muted)] transition hover:border-blue-500 hover:text-blue-600"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Right Interactive Timeline */}
            <div style={{ width: timelineWidth }} className="relative shrink-0 select-none">
              {/* Date Ticks Header */}
              <div className="relative flex h-9 border-b border-[var(--mm-border)] bg-[var(--mm-surface-muted)]/60">
                {dayTicks.map((tick) => (
                  <div
                    key={tick.iso}
                    style={{ width: dayWidth }}
                    className={[
                      'flex shrink-0 items-center justify-center border-r border-[var(--mm-border)]/50 font-mono text-[10px] text-[var(--mm-text-muted)]',
                      tick.isWeekend ? 'bg-[var(--mm-surface-muted)]/70' : '',
                    ].join(' ')}
                  >
                    {tick.dayIdx % labelEvery === 0 ? tick.shortLabel : ''}
                  </div>
                ))}
              </div>

              {/* Timeline Body Container */}
              <div style={{ height: taskYCenters.totalHeight }} className="relative">
                {/* Vertical Day Gridlines */}
                <div className="pointer-events-none absolute inset-0 flex">
                  {dayTicks.map((tick) => (
                    <div
                      key={tick.iso}
                      style={{ width: dayWidth }}
                      className={[
                        'h-full shrink-0 border-r border-[var(--mm-border)]/35',
                        tick.isWeekend ? 'bg-[var(--mm-surface-muted)]/25' : '',
                      ].join(' ')}
                    />
                  ))}
                </div>

                {/* Dependency Arrows SVG Layer */}
                <svg
                  width={timelineWidth}
                  height={taskYCenters.totalHeight}
                  className="pointer-events-none absolute inset-0 overflow-visible"
                >
                  {rows.map((row) => {
                    if (row.type !== 'task' || !row.task.afterId) return null;
                    const dep = schedule.byId.get(row.task.afterId);
                    if (!dep) return null;
                    const y1 = taskYCenters.map.get(dep.task.uid);
                    const y2 = taskYCenters.map.get(row.task.uid);
                    if (y1 === undefined || y2 === undefined) return null;
                    const x1 = diffDays(schedule.minMs, dep.endMs) * dayWidth;
                    const x2 = diffDays(schedule.minMs, row.resolved.startMs) * dayWidth;
                    const midX = Math.max(x1 + 8, x2 - 8);
                    return (
                      <path
                        key={`dep_${dep.task.uid}_${row.task.uid}`}
                        d={`M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`}
                        fill="none"
                        stroke={theme.flowEdgeColor}
                        strokeWidth={1.3}
                        strokeDasharray="3 2"
                        opacity={0.75}
                      />
                    );
                  })}
                </svg>

                {/* Row Strips & Interactive Task Bars */}
                {rows.map((row) => {
                  if (row.type === 'section') {
                    return (
                      <div
                        key={`tl_${row.section.uid}`}
                        style={{ height: row.height }}
                        onClick={() => setSelection({ nodeId: row.section.uid })}
                        className="border-b border-[var(--mm-border)] bg-[var(--mm-surface-muted)]/35"
                      />
                    );
                  }

                  const { task, resolved, sectionIdx } = row;
                  const selected = selectedNodeId === task.uid;
                  const isMatch = q.length > 0 && task.label.toLowerCase().includes(q);
                  const isDraggingMove =
                    dragState?.kind === 'move' && dragState.taskUid === task.uid;
                  const isDraggingResize =
                    dragState?.kind === 'resize' && dragState.taskUid === task.uid;

                  const offsetDays =
                    diffDays(schedule.minMs, resolved.startMs) +
                    (isDraggingMove ? dragState.deltaDays : 0);
                  const displayDuration = Math.max(
                    resolved.isMilestone ? 0 : 1,
                    resolved.durationDays + (isDraggingResize ? dragState.deltaDays : 0),
                  );

                  const leftPx = offsetDays * dayWidth;
                  const widthPx = Math.max(dayWidth * 0.75, displayDuration * dayWidth);
                  const colors = getBarColors(task, sectionIdx);
                  const labelOutside = fullText && barLabelOverflows(task.label, widthPx);

                  return (
                    <div
                      key={`tl_${task.uid}`}
                      style={{ height: row.height }}
                      onClick={() => setSelection({ nodeId: task.uid })}
                      className={[
                        'relative flex items-center border-b border-[var(--mm-border)]/50',
                        selected ? 'bg-sky-500/5' : '',
                      ].join(' ')}
                    >
                      {resolved.isMilestone ? (
                        <div
                          data-no-pan="true"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ nodeId: task.uid });
                            setDragState({
                              kind: 'move',
                              taskUid: task.uid,
                              origStartIso: resolved.startIso,
                              startClientX: e.clientX,
                              deltaDays: 0,
                            });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingNodeId(task.uid);
                          }}
                          style={{ left: leftPx - 10 }}
                          title={`${task.label} (${resolved.startIso})`}
                          className={[
                            'absolute flex h-5 w-5 rotate-45 cursor-grab items-center justify-center rounded-[3px] border-2 border-amber-600 bg-amber-400 shadow-sm transition active:cursor-grabbing',
                            selected ? 'ring-2 ring-sky-500 ring-offset-2' : '',
                            isMatch ? 'ring-2 ring-amber-400 ring-offset-2' : '',
                          ].join(' ')}
                        />
                      ) : (
                        <div
                          data-no-pan="true"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ nodeId: task.uid });
                            setDragState({
                              kind: 'move',
                              taskUid: task.uid,
                              origStartIso: resolved.startIso,
                              startClientX: e.clientX,
                              deltaDays: 0,
                            });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingNodeId(task.uid);
                          }}
                          style={{
                            left: leftPx,
                            width: widthPx,
                            backgroundColor: colors.bg,
                            borderColor: colors.border,
                            color: colors.text,
                          }}
                          title={`${task.label}: ${resolved.startIso} (${displayDuration}d)`}
                          className={[
                            'group absolute flex h-7 cursor-grab items-center justify-between overflow-hidden rounded-lg border px-2 text-[11px] font-medium shadow-xs transition-shadow active:cursor-grabbing',
                            selected ? 'ring-2 ring-sky-500 ring-offset-1 shadow-md' : 'hover:shadow-md',
                            isMatch ? 'ring-2 ring-amber-400 ring-offset-1' : '',
                          ].join(' ')}
                        >
                          {labelOutside ? <span /> : <span className="truncate">{task.label}</span>}
                          {widthPx > 66 && (
                            <span className="ml-1 shrink-0 font-mono text-[10px] opacity-80">
                              {displayDuration}d
                            </span>
                          )}
                          {/* Right resize handle */}
                          <div
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelection({ nodeId: task.uid });
                              setDragState({
                                kind: 'resize',
                                taskUid: task.uid,
                                origDurationDays: resolved.durationDays,
                                startClientX: e.clientX,
                                deltaDays: 0,
                              });
                            }}
                            title={lang === 'zh' ? '拖动调整工期' : 'Drag to resize duration'}
                            className="absolute bottom-0 right-0 top-0 w-2.5 cursor-ew-resize bg-black/0 transition hover:bg-black/20"
                          />
                        </div>
                      )}
                      {!resolved.isMilestone && labelOutside && (
                        <span
                          style={{ left: leftPx + widthPx + 6 }}
                          className="pointer-events-none absolute whitespace-nowrap text-[11px] font-medium text-[var(--mm-text)]"
                        >
                          {task.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom-left zoom controls */}
      <div
        data-no-pan="true"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-4 left-4 z-10 flex items-center gap-1 rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-1 shadow-md backdrop-blur"
      >
        <button
          type="button"
          onClick={zoomOut}
          className="rounded-lg p-1.5 text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]"
          title={lang === 'zh' ? '缩小画布' : 'Zoom Out'}
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="min-w-[44px] text-center text-xs font-medium text-[var(--mm-text-muted)]">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={zoomIn}
          className="rounded-lg p-1.5 text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]"
          title={lang === 'zh' ? '放大画布' : 'Zoom In'}
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={fitToViewport}
          className="rounded-lg p-1.5 text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]"
          title={lang === 'zh' ? '适应画布' : 'Fit View'}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
