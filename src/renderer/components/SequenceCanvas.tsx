import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Maximize2,
  MessageSquarePlus,
  Plus,
  Trash2,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SequenceAST, SequenceItem } from '@shared/types';
import {
  addSequenceMessage,
  addSequenceParticipant,
  deleteSequenceItem,
  deleteSequenceParticipant,
  moveSequenceItem,
  updateSequenceItem,
  updateSequenceParticipant,
} from '@shared/mermaid/sequenceOps';
import { serializeSequence } from '@shared/mermaid/sequenceSerializer';
import type { DiagramTheme } from '../themes/themes';
import { useAppStore } from '../store/useAppStore';
import { useCanvasPanZoom } from '../utils/useCanvasPanZoom';
import { estimateTextWidth, estimateWrappedLines } from '../utils/layout';
import { useCenterOnSearchFocusElement } from '../utils/useSearchFocus';

interface SequenceCanvasProps {
  ast: SequenceAST;
  theme: DiagramTheme;
  selectedNodeId?: string;
  editingNodeId?: string;
  searchQuery: string;
  fitViewTrigger: number;
}

const COL_GAP = 196;
const PAD_X = 110;
const HEADER_H = 82;
const ROW_H = 58;
const FOOTER_H = 68;
/** `text-xs` line height */
const TEXT_LINE_H = 16;
/** Room for a participant name inside its 144px header / footer box */
const PARTICIPANT_TEXT_W = 118;

interface SequenceRowLayout {
  top: number;
  height: number;
  /** Y of a message arrow within its row */
  arrowY: number;
}

function textLines(text: string, boxW: number, fullText: boolean): number {
  return fullText ? estimateWrappedLines(estimateTextWidth(text, 12), boxW) : 1;
}

function messageLabelBox(x1: number, x2: number, isSelf: boolean): { left: number; width: number } {
  const leftX = Math.min(x1, x2);
  const rightX = Math.max(x1, x2);
  return {
    left: isSelf ? x1 + 60 : Math.max(44, leftX + 8),
    width: isSelf ? 160 : Math.max(120, rightX - leftX - 16),
  };
}

function noteBox(
  item: Extract<SequenceItem, { type: 'note' }>,
  participantX: Map<string, number>,
): { left: number; width: number } {
  const xs = item.actors.map((a) => participantX.get(a) ?? PAD_X);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  if (item.placement === 'right of') return { left: maxX + 12, width: 152 };
  if (item.placement === 'left of') return { left: Math.max(44, minX - 164), width: 152 };
  return { left: minX - 68, width: Math.max(136, maxX - minX + 136) };
}

/**
 * Row geometry for the sequence board. Rows keep their fixed compact height unless
 * full-text mode wraps a message or note onto more lines.
 */
function layoutSequenceRows(
  ast: SequenceAST,
  participantX: Map<string, number>,
  fullText: boolean,
): { rows: SequenceRowLayout[]; totalHeight: number } {
  const rows: SequenceRowLayout[] = [];
  let top = 0;
  for (const item of ast.items) {
    let height = ROW_H;
    let arrowY = 36;
    if (item.type === 'message') {
      const x1 = participantX.get(item.from) ?? PAD_X;
      const x2 = participantX.get(item.to) ?? PAD_X;
      const isSelf = item.from === item.to;
      const { width } = messageLabelBox(x1, x2, isSelf);
      const textW = width - 16 - (ast.autonumber ? 22 : 0);
      const labelH = textLines(item.text, textW, fullText) * TEXT_LINE_H + 4;
      if (isSelf) {
        height = Math.max(ROW_H, labelH + 18);
      } else {
        arrowY = labelH + 16;
        height = Math.max(ROW_H, arrowY + 22);
      }
    } else if (item.type === 'note') {
      const { width } = noteBox(item, participantX);
      const boxH = textLines(item.text, width - 22, fullText) * TEXT_LINE_H + 14;
      height = Math.max(ROW_H, boxH + 16);
    }
    rows.push({ top, height, arrowY });
    top += height;
  }
  return { rows, totalHeight: top };
}

export const SequenceCanvas: React.FC<SequenceCanvasProps> = ({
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

  const [inlineDraft, setInlineDraft] = useState('');
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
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
    if (!editingNodeId) return;
    const p = ast.participants.find((x) => x.uid === editingNodeId);
    if (p) {
      setInlineDraft(p.alias ?? p.id);
    } else {
      const it = ast.items.find((x) => x.uid === editingNodeId);
      if (it && (it.type === 'message' || it.type === 'note')) {
        setInlineDraft(it.text);
      }
    }
    requestAnimationFrame(() => {
      inlineInputRef.current?.focus();
      inlineInputRef.current?.select();
    });
  }, [editingNodeId, ast.participants, ast.items]);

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
      if (editingNodeId) return;

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const afterItemUid = selectedNodeId?.startsWith('si_') ? selectedNodeId : undefined;
        const { ast: nextAst, newItemUid } = addSequenceMessage(ast, {
          text: lang === 'zh' ? '新消息' : 'New message',
          afterItemUid,
        });
        updateActiveCode(serializeSequence(nextAst), {
          selectNodeId: newItemUid,
          editingNodeId: newItemUid,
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
        if (selectedNodeId.startsWith('sp_')) {
          const { ast: nextAst, nextSelectUid } = deleteSequenceParticipant(ast, selectedNodeId);
          updateActiveCode(serializeSequence(nextAst), {
            selectNodeId: nextSelectUid,
            clearSelection: !nextSelectUid,
          });
        } else if (selectedNodeId.startsWith('si_')) {
          const { ast: nextAst, nextSelectUid } = deleteSequenceItem(ast, selectedNodeId);
          updateActiveCode(serializeSequence(nextAst), {
            selectNodeId: nextSelectUid,
            clearSelection: !nextSelectUid,
          });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ast, selectedNodeId, editingNodeId, lang, updateActiveCode, setEditingNodeId]);

  const commitInlineEdit = () => {
    if (!editingNodeId) return;
    const trimmed = inlineDraft.trim();
    if (editingNodeId.startsWith('sp_')) {
      const p = ast.participants.find((x) => x.uid === editingNodeId);
      if (p && trimmed && trimmed !== (p.alias ?? p.id)) {
        const { ast: nextAst, nextParticipantUid } = updateSequenceParticipant(ast, editingNodeId, {
          alias: trimmed,
        });
        updateActiveCode(serializeSequence(nextAst), { selectNodeId: nextParticipantUid });
      } else {
        setEditingNodeId(undefined);
      }
    } else if (editingNodeId.startsWith('si_')) {
      const it = ast.items.find((x) => x.uid === editingNodeId);
      if (it && (it.type === 'message' || it.type === 'note') && trimmed !== it.text) {
        const nextAst = updateSequenceItem(ast, editingNodeId, { text: trimmed || it.text });
        updateActiveCode(serializeSequence(nextAst), { selectNodeId: editingNodeId });
      } else {
        setEditingNodeId(undefined);
      }
    }
  };

  const participantX = useMemo(() => {
    const map = new Map<string, number>();
    ast.participants.forEach((p, idx) => {
      map.set(p.id, PAD_X + idx * COL_GAP);
    });
    return map;
  }, [ast.participants]);

  const q = searchQuery.trim().toLowerCase();
  const boardWidth = Math.max(520, PAD_X * 2 + Math.max(1, ast.participants.length - 1) * COL_GAP + 76);
  const rowLayout = useMemo(
    () => layoutSequenceRows(ast, participantX, fullText),
    [ast, participantX, fullText],
  );
  // Wrapped participant names push the lifelines down / the footer taller
  const extraNameH = Math.max(
    0,
    ...ast.participants.map(
      (p) => (textLines(p.alias || p.id, PARTICIPANT_TEXT_W, fullText) - 1) * TEXT_LINE_H,
    ),
  );
  const headerH = HEADER_H + extraNameH;
  const footerH = FOOTER_H + extraNameH;
  const bodyHeight = Math.max(120, rowLayout.totalHeight + 28);
  const boardHeight = headerH + bodyHeight + footerH;
  const wrapCls = 'whitespace-normal break-words [overflow-wrap:anywhere]';

  let msgNum = 0;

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
          style={{ width: boardWidth, minHeight: boardHeight }}
          className="relative rounded-2xl border border-[var(--mm-border)] bg-[var(--mm-surface)] px-4 py-4 shadow-sm"
        >
            {/* Vertical dashed lifelines */}
            <svg
              width={boardWidth}
              height={boardHeight}
              className="pointer-events-none absolute inset-0"
            >
              {ast.participants.map((p, idx) => {
                const cx = PAD_X + idx * COL_GAP;
                const palette = theme.branchPalette[idx % theme.branchPalette.length];
                return (
                  <line
                    key={`life_${p.uid}`}
                    x1={cx}
                    y1={headerH - 6}
                    x2={cx}
                    y2={headerH + bodyHeight + 8}
                    stroke={selectedNodeId === p.uid ? '#0ea5e9' : palette.stroke}
                    strokeOpacity={selectedNodeId === p.uid ? 0.85 : 0.38}
                    strokeWidth={selectedNodeId === p.uid ? 2.2 : 1.5}
                    strokeDasharray="6 5"
                  />
                );
              })}
            </svg>

            {/* Top Participant / Actor Headers */}
            {ast.participants.map((p, idx) => {
              const cx = PAD_X + idx * COL_GAP;
              const palette = theme.branchPalette[idx % theme.branchPalette.length];
              const selected = selectedNodeId === p.uid;
              const editing = editingNodeId === p.uid;
              const displayName = p.alias || p.id;
              const isMatch =
                q.length > 0 &&
                (displayName.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));

              return (
                <div
                  key={`head_${p.uid}`}
                  data-search-id={p.uid}
                  onClick={() => setSelection({ nodeId: p.uid })}
                  onDoubleClick={() => setEditingNodeId(p.uid)}
                  style={{
                    left: cx - 72,
                    top: 16,
                    width: 144,
                    backgroundColor: palette.fill,
                    borderColor: palette.stroke,
                    color: palette.text,
                  }}
                  className={[
                    'absolute z-10 flex min-h-[52px] cursor-pointer flex-col items-center justify-center rounded-xl border-[1.75px] px-2.5 py-1.5 text-center shadow-xs transition',
                    selected ? 'ring-2 ring-sky-500 ring-offset-2 shadow-md' : 'hover:shadow-md',
                    isMatch ? 'ring-2 ring-amber-400 ring-offset-2' : '',
                  ].join(' ')}
                >
                  {p.kind === 'actor' && (
                    <User className="mb-0.5 h-3.5 w-3.5 shrink-0 opacity-85" />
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
                      style={{ color: palette.text }}
                      className="w-full bg-transparent text-center text-xs font-semibold outline-none"
                    />
                  ) : (
                    <span className={['w-full text-xs font-semibold', fullText ? wrapCls : 'truncate'].join(' ')}>
                      {displayName}
                    </span>
                  )}
                  {p.alias && p.alias !== p.id && !editing && (
                    <span className="font-mono text-[10px] opacity-60">{p.id}</span>
                  )}
                </div>
              );
            })}

            {/* Quick "+ Participant" button at top right of lifelines */}
            <button
              type="button"
              title={lang === 'zh' ? '添加参与角色' : 'Add Participant'}
              onClick={() => {
                const { ast: nextAst, newParticipantUid } = addSequenceParticipant(ast, {
                  alias: lang === 'zh' ? `角色 ${ast.participants.length + 1}` : `Actor ${ast.participants.length + 1}`,
                });
                updateActiveCode(serializeSequence(nextAst), {
                  selectNodeId: newParticipantUid,
                  editingNodeId: newParticipantUid,
                });
              }}
              style={{
                left: PAD_X + Math.max(0, ast.participants.length - 1) * COL_GAP + 86,
                top: 24,
              }}
              className="absolute z-10 flex h-9 w-9 items-center justify-center rounded-xl border border-dashed border-[var(--mm-border)] bg-[var(--mm-bg)] text-[var(--mm-text-muted)] transition hover:border-blue-500 hover:text-blue-600"
            >
              <Plus className="h-4 w-4" />
            </button>

            {/* Message, Note, and Raw Rows */}
            <div style={{ marginTop: headerH - 12 }} className="relative">
              {ast.items.map((item, idx) => {
                const { top: rowTop, height: rowH, arrowY: ay } = rowLayout.rows[idx];
                const selected = selectedNodeId === item.uid;
                const editing = editingNodeId === item.uid;

                if (item.type === 'message') {
                  msgNum += 1;
                  const currentNum = msgNum;
                  const x1 = participantX.get(item.from) ?? PAD_X;
                  const x2 = participantX.get(item.to) ?? PAD_X;
                  const isSelf = item.from === item.to;
                  const isDashed = item.arrow.startsWith('--') || item.arrow.startsWith('<<--');
                  const isCross = item.arrow.endsWith('x');
                  const isAsync = item.arrow.endsWith(')');
                  const isBi = item.arrow.startsWith('<<');
                  const hasFilledHead = item.arrow.endsWith('>>');
                  const strokeColor = selected ? '#0ea5e9' : theme.flowEdgeColor;
                  const isMatch = q.length > 0 && item.text.toLowerCase().includes(q);

                  const labelCenterX = isSelf ? x1 + 66 : (x1 + x2) / 2;
                  const labelBox = messageLabelBox(x1, x2, isSelf);
                  const dir = x2 >= x1 ? 1 : -1;

                  return (
                    <div
                      key={item.uid}
                      data-search-id={item.uid}
                      style={{ top: rowTop, height: rowH }}
                      onClick={() => setSelection({ nodeId: item.uid })}
                      onDoubleClick={() => setEditingNodeId(item.uid)}
                      className={[
                        'group absolute left-0 right-0 cursor-pointer rounded-lg transition',
                        selected ? 'bg-sky-500/8 ring-1 ring-sky-500/40' : 'hover:bg-[var(--mm-surface-muted)]/40',
                        isMatch ? 'bg-amber-400/12' : '',
                      ].join(' ')}
                    >
                      {/* Row quick reorder / delete controls on left edge */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-1 top-1/2 z-20 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-0.5 opacity-0 shadow-xs transition group-hover:opacity-100"
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            const { ast: nextAst, nextItemUid } = moveSequenceItem(ast, item.uid, 'up');
                            updateActiveCode(serializeSequence(nextAst), { selectNodeId: nextItemUid });
                          }}
                          className="rounded p-0.5 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === ast.items.length - 1}
                          onClick={() => {
                            const { ast: nextAst, nextItemUid } = moveSequenceItem(ast, item.uid, 'down');
                            updateActiveCode(serializeSequence(nextAst), { selectNodeId: nextItemUid });
                          }}
                          className="rounded p-0.5 text-[var(--mm-text-muted)] hover:bg-[var(--mm-surface-muted)] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const { ast: nextAst, nextSelectUid } = deleteSequenceItem(ast, item.uid);
                            updateActiveCode(serializeSequence(nextAst), {
                              selectNodeId: nextSelectUid,
                              clearSelection: !nextSelectUid,
                            });
                          }}
                          className="rounded p-0.5 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Arrow SVG */}
                      <svg
                        width={boardWidth}
                        height={rowH}
                        className="pointer-events-none absolute inset-0 overflow-visible"
                      >
                        {isSelf ? (
                          <>
                            <path
                              d={`M ${x1} 22 L ${x1 + 54} 22 L ${x1 + 54} 42 L ${x1 + 6} 42`}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={2}
                              strokeDasharray={isDashed ? '5 4' : undefined}
                            />
                            <polygon
                              points={`${x1},42 ${x1 + 9},37 ${x1 + 9},47`}
                              fill={strokeColor}
                            />
                          </>
                        ) : (
                          <>
                            <line
                              x1={x1}
                              y1={ay}
                              x2={x2 - dir * (isCross ? 6 : 2)}
                              y2={ay}
                              stroke={strokeColor}
                              strokeWidth={2}
                              strokeDasharray={isDashed ? '6 4' : undefined}
                            />
                            {/* Right / target arrowhead */}
                            {isCross ? (
                              <g stroke={strokeColor} strokeWidth={2}>
                                <line x1={x2 - 5} y1={ay - 5} x2={x2 + 5} y2={ay + 5} />
                                <line x1={x2 + 5} y1={ay - 5} x2={x2 - 5} y2={ay + 5} />
                              </g>
                            ) : isAsync ? (
                              <polyline
                                points={`${x2 - dir * 10},${ay - 6} ${x2},${ay} ${x2 - dir * 10},${ay + 6}`}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={2}
                              />
                            ) : hasFilledHead || isBi ? (
                              <polygon
                                points={`${x2},${ay} ${x2 - dir * 10},${ay - 5} ${x2 - dir * 10},${ay + 5}`}
                                fill={strokeColor}
                              />
                            ) : null}

                            {/* Left arrowhead for bidirectional */}
                            {isBi && (
                              <polygon
                                points={`${x1},${ay} ${x1 + dir * 10},${ay - 5} ${x1 + dir * 10},${ay + 5}`}
                                fill={strokeColor}
                              />
                            )}
                          </>
                        )}
                      </svg>

                      {/* Message Text Label */}
                      <div
                        style={{
                          left: labelBox.left,
                          width: labelBox.width,
                          top: 6,
                        }}
                        className="absolute z-10 flex items-center justify-center"
                      >
                        <div
                          style={{ left: labelCenterX }}
                          className={[
                            'inline-flex max-w-full gap-1.5 rounded-md bg-[var(--mm-surface)]/92 px-2 py-0.5 text-xs text-[var(--mm-text)]',
                            fullText ? 'items-start' : 'items-center',
                          ].join(' ')}
                        >
                          {ast.autonumber && (
                            <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[10px] font-bold text-white">
                              {currentNum}
                            </span>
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
                              className="min-w-[90px] rounded border border-sky-500 bg-[var(--mm-bg)] px-1.5 py-0.5 text-center text-xs outline-none"
                            />
                          ) : (
                            <span className={['font-medium', fullText ? wrapCls : 'truncate'].join(' ')}>
                              {item.text}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                if (item.type === 'note') {
                  const { left: noteLeft, width: noteW } = noteBox(item, participantX);
                  const isMatch = q.length > 0 && item.text.toLowerCase().includes(q);

                  return (
                    <div
                      key={item.uid}
                      style={{ top: rowTop, height: rowH }}
                      onClick={() => setSelection({ nodeId: item.uid })}
                      onDoubleClick={() => setEditingNodeId(item.uid)}
                      className="group absolute left-0 right-0 flex items-center"
                    >
                      <div
                        data-search-id={item.uid}
                        style={{ left: noteLeft, width: noteW }}
                        className={[
                          'absolute z-10 cursor-pointer rounded-lg border border-amber-400/70 bg-amber-50 px-2.5 py-1.5 text-center text-xs font-medium text-amber-950 shadow-xs transition dark:border-amber-500/50 dark:bg-amber-950/60 dark:text-amber-100',
                          selected ? 'ring-2 ring-sky-500 ring-offset-1 shadow-md' : 'hover:shadow-md',
                          isMatch ? 'ring-2 ring-amber-400' : '',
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
                            className="w-full bg-transparent text-center text-xs outline-none"
                          />
                        ) : (
                          <span className={['block', fullText ? wrapCls : 'truncate'].join(' ')}>
                            {item.text}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                }

                // Raw Mermaid block directive line (loop/alt/opt/end/etc.)
                return (
                  <div
                    key={item.uid}
                    style={{ top: rowTop, height: rowH }}
                    className="absolute left-12 right-12 flex items-center justify-center"
                  >
                    <div className="rounded-md border border-dashed border-[var(--mm-border)] bg-[var(--mm-surface-muted)]/75 px-3 py-1 font-mono text-[11px] text-[var(--mm-text-muted)]">
                      {item.raw}
                    </div>
                  </div>
                );
              })}

              {/* Quick "+ Add Message" button at bottom of sequence body */}
              <div
                style={{ top: rowLayout.totalHeight + 4 }}
                className="absolute left-0 right-0 flex justify-center"
              >
                <button
                  type="button"
                  onClick={() => {
                    const { ast: nextAst, newItemUid } = addSequenceMessage(ast, {
                      text: lang === 'zh' ? '新消息' : 'New message',
                    });
                    updateActiveCode(serializeSequence(nextAst), {
                      selectNodeId: newItemUid,
                      editingNodeId: newItemUid,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--mm-border)] bg-[var(--mm-bg)] px-3 py-1 text-[11px] font-medium text-[var(--mm-text-muted)] transition hover:border-blue-500 hover:text-blue-600"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '添加消息 (Enter)' : 'Add Message (Enter)'}
                </button>
              </div>
            </div>

            {/* Bottom Participant Footers */}
            {ast.participants.map((p, idx) => {
              const cx = PAD_X + idx * COL_GAP;
              const palette = theme.branchPalette[idx % theme.branchPalette.length];
              const displayName = p.alias || p.id;
              return (
                <div
                  key={`foot_${p.uid}`}
                  onClick={() => setSelection({ nodeId: p.uid })}
                  style={{
                    left: cx - 72,
                    top: headerH + bodyHeight + 8,
                    width: 144,
                    backgroundColor: palette.fill,
                    borderColor: palette.stroke,
                    color: palette.text,
                  }}
                  className={[
                    'absolute z-10 flex cursor-pointer items-center justify-center rounded-xl border px-2.5 text-center text-xs font-semibold opacity-90 shadow-xs',
                    fullText ? 'min-h-10 py-1.5' : 'h-10',
                  ].join(' ')}
                >
                  <span className={fullText ? `w-full ${wrapCls}` : 'truncate'}>{displayName}</span>
                </div>
              );
            })}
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
