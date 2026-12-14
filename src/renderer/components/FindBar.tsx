import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { fmt, getDict } from '../i18n';
import { findSearchMatches, stepMatchIndex } from '../utils/search';

/**
 * Floating Cmd/Ctrl+F bar over the visual canvas: type to jump to the first match,
 * Enter / Shift+Enter to cycle, Esc to close and clear the highlights.
 */
export const FindBar: React.FC = () => {
  const tab = useAppStore(getActiveTab);
  const lang = useAppStore((s) => s.lang);
  const findOpen = useAppStore((s) => s.findOpen);
  const findFocusSeq = useAppStore((s) => s.findFocusSeq);
  const viewMode = useAppStore((s) => s.viewMode);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const closeFind = useAppStore((s) => s.closeFind);
  const setSelection = useAppStore((s) => s.setSelection);
  const revealNodes = useAppStore((s) => s.revealNodes);
  const focusSearchMatch = useAppStore((s) => s.focusSearchMatch);

  const dict = getDict(lang);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [index, setIndex] = useState(-1);
  const visible = findOpen && viewMode === 'visual' && tab.detection.kind !== 'other';

  const { detection, mindmapAst, flowchartAst, ganttAst, sequenceAst, orgchartAst, networkAst } = tab;
  const matches = useMemo(
    () =>
      findSearchMatches(
        { detection, mindmapAst, flowchartAst, ganttAst, sequenceAst, orgchartAst, networkAst },
        searchQuery,
      ),
    [detection, mindmapAst, flowchartAst, ganttAst, sequenceAst, orgchartAst, networkAst, searchQuery],
  );

  const goTo = useCallback(
    (i: number) => {
      const match = matches[i];
      if (!match) return;
      setIndex(i);
      if (match.ancestors.length > 0) revealNodes(match.ancestors);
      setSelection({ nodeId: match.id });
      focusSearchMatch(match.id);
    },
    [matches, revealNodes, setSelection, focusSearchMatch],
  );

  const step = (direction: 1 | -1) => {
    const next = stepMatchIndex(Math.min(index, matches.length - 1), matches.length, direction);
    if (next >= 0) goTo(next);
  };

  // Like a browser's find bar: typing jumps straight to the first match
  const lastQueryRef = useRef(searchQuery);
  useEffect(() => {
    if (!visible || searchQuery === lastQueryRef.current) return;
    lastQueryRef.current = searchQuery;
    if (matches.length > 0) goTo(0);
    else setIndex(-1);
  }, [visible, searchQuery, matches, goTo]);

  useEffect(() => {
    setIndex(-1);
  }, [tab.id]);

  useEffect(() => {
    if (!visible) return;
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, [visible, findFocusSeq]);

  // Esc closes the bar even after focus moved back onto the canvas
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return;
      closeFind();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, closeFind]);

  if (!visible) return null;

  const close = () => {
    closeFind();
    inputRef.current?.blur();
  };

  const hasQuery = searchQuery.trim().length > 0;
  const iconBtnCls =
    'rounded-md p-1 text-[var(--mm-text-muted)] transition hover:bg-[var(--mm-surface-muted)] hover:text-[var(--mm-text)] disabled:pointer-events-none disabled:opacity-35';

  return (
    <div
      data-no-pan="true"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute left-4 top-4 z-30 flex items-center gap-1 rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 py-1 pl-2.5 pr-1 shadow-lg backdrop-blur-md"
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-[var(--mm-text-muted)]" />
      <input
        ref={inputRef}
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={(e) => {
          const mod = e.ctrlKey || e.metaKey;
          const key = e.key.toLowerCase();
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close();
          } else if (mod && key === 'f') {
            e.preventDefault();
            e.stopPropagation();
            inputRef.current?.select();
          } else if (mod && (key === 'z' || key === 'y')) {
            // Undo typing in the box instead of the diagram history
            e.stopPropagation();
          }
        }}
        placeholder={dict.find.placeholder}
        aria-label={dict.find.title}
        className="h-7 w-56 bg-transparent px-1 text-xs text-[var(--mm-text)] outline-none placeholder:text-[var(--mm-text-muted)]"
      />
      <span
        className={[
          'min-w-[44px] shrink-0 text-center font-mono text-[11px]',
          hasQuery && matches.length === 0 ? 'text-rose-500' : 'text-[var(--mm-text-muted)]',
        ].join(' ')}
      >
        {!hasQuery
          ? ''
          : matches.length === 0
            ? dict.find.noResults
            : fmt(dict.find.counter, {
                current: index < 0 ? 0 : Math.min(index, matches.length - 1) + 1,
                total: matches.length,
              })}
      </span>
      <div className="mx-0.5 h-4 w-px bg-[var(--mm-border)]" />
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={matches.length === 0}
        title={dict.find.prev}
        className={iconBtnCls}
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => step(1)}
        disabled={matches.length === 0}
        title={dict.find.next}
        className={iconBtnCls}
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={close} title={dict.find.close} className={iconBtnCls}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
