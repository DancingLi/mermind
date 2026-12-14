import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import type { OrgChartAST } from '@shared/types';
import {
  addOrgChartChild,
  addOrgChartSibling,
  deleteOrgChartNode,
  findOrgChartNode,
  isOrgChartDescendant,
  promoteOrgChartNode,
  reparentOrgChartNode,
  updateOrgChartNode,
} from '@shared/mermaid/orgchartOps';
import { serializeOrgChart } from '@shared/mermaid/orgchartSerializer';
import type { DiagramTheme } from '../themes/themes';
import { layoutOrgChart, type OrgChartFlowNodeData } from '../utils/orgchartLayout';
import { useAppStore } from '../store/useAppStore';
import { useCenterOnSearchFocus } from '../utils/useSearchFocus';

interface OrgChartCanvasProps {
  ast: OrgChartAST;
  theme: DiagramTheme;
  collapsedUids: string[];
  selectedNodeId?: string;
  editingNodeId?: string;
  searchQuery: string;
  fitViewTrigger: number;
  onNodesMeasured?: (nodes: Node[]) => void;
}

const OrgChartNodeCard: React.FC<NodeProps<Node<OrgChartFlowNodeData>>> = ({
  id,
  data,
  selected,
}) => {
  const {
    node,
    depth,
    branchIndex,
    direction,
    collapsed,
    hiddenChildCount,
    theme,
    isSearchMatch,
    isDropTarget,
    fullText,
  } = data;

  const activeTab = useAppStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const lang = useAppStore((s) => s.lang);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const toggleCollapseUid = useAppStore((s) => s.toggleCollapseUid);

  const isEditing = activeTab?.editingNodeId === id;
  const [nameDraft, setNameDraft] = useState(node.name);
  const [roleDraft, setRoleDraft] = useState(node.role ?? '');
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const prevKeyRef = useRef(`${node.name}\n${node.role ?? ''}`);
  const wasEditingRef = useRef(isEditing);

  const curKey = `${node.name}\n${node.role ?? ''}`;
  if (prevKeyRef.current !== curKey || (!wasEditingRef.current && isEditing)) {
    prevKeyRef.current = curKey;
    if (nameDraft !== node.name) setNameDraft(node.name);
    if (roleDraft !== (node.role ?? '')) setRoleDraft(node.role ?? '');
  }
  wasEditingRef.current = isEditing;

  useEffect(() => {
    if (isEditing && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditing]);

  const commitEdit = () => {
    const trimmedName = nameDraft.trim();
    const trimmedRole = roleDraft.trim();
    const nextName = trimmedName || node.name;
    const nextRole = trimmedRole || undefined;

    if (
      activeTab?.orgchartAst &&
      (nextName !== node.name || nextRole !== node.role)
    ) {
      const nextAst = updateOrgChartNode(activeTab.orgchartAst, id, {
        name: nextName,
        role: nextRole,
      });
      updateActiveCode(serializeOrgChart(nextAst), { selectNodeId: id });
    } else {
      setEditingNodeId(undefined);
    }
  };

  const isRoot = depth === 0;
  const palette = theme.branchPalette[branchIndex % theme.branchPalette.length];

  const accentColor = node.style?.stroke ?? (isRoot ? theme.rootFill : palette.stroke);
  const bg = node.style?.fill ?? (isRoot ? theme.rootFill : theme.leafFill);
  const border = node.style?.stroke ?? (isRoot ? theme.rootStroke : palette.stroke + '88');
  const textColor = node.style?.color ?? (isRoot ? theme.rootText : theme.leafText);

  const hasChildren = node.children.length > 0;

  return (
    <div
      ref={cardRef}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditingNodeId(id);
      }}
      onBlur={(e) => {
        if (!isEditing) return;
        const related = e.relatedTarget as globalThis.Node | null;
        if (related && cardRef.current?.contains(related)) return;
        commitEdit();
      }}
      style={{
        backgroundColor: bg,
        borderColor: isDropTarget ? '#2563eb' : border,
        color: textColor,
      }}
      className={[
        'group relative flex h-full w-full flex-col items-center justify-center overflow-visible rounded-xl border-[1.75px] px-3.5 py-2 shadow-sm transition-shadow duration-150',
        selected ? 'ring-2 ring-sky-500 ring-offset-2 ring-offset-transparent shadow-md' : 'hover:shadow-md',
        isSearchMatch ? 'ring-2 ring-amber-400 ring-offset-2' : '',
        isDropTarget ? 'scale-[1.04] border-dashed ring-2 ring-blue-500 ring-offset-2' : '',
      ].join(' ')}
    >
      {/* Top executive/department color strip for non-root cards */}
      {!isRoot && (
        <div
          style={{ backgroundColor: accentColor }}
          className="pointer-events-none absolute left-2 right-2 top-0 h-[3px] rounded-b-full opacity-90"
        />
      )}

      <Handle id="top-target" type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />
      <Handle id="left-target" type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />
      <Handle id="bottom-source" type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />
      <Handle id="right-source" type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />

      {isEditing ? (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="nodrag nopan flex w-full flex-col items-center gap-0.5"
        >
          <input
            ref={nameInputRef}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder={lang === 'zh' ? '姓名 / 部门' : 'Name / Dept'}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setNameDraft(node.name);
                setRoleDraft(node.role ?? '');
                setEditingNodeId(undefined);
              }
            }}
            style={{ color: textColor }}
            className="w-full bg-transparent text-center text-[13.5px] font-semibold outline-none"
          />
          <input
            value={roleDraft}
            onChange={(e) => setRoleDraft(e.target.value)}
            placeholder={lang === 'zh' ? '职位 / 职责（可选）' : 'Role / Title (optional)'}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setNameDraft(node.name);
                setRoleDraft(node.role ?? '');
                setEditingNodeId(undefined);
              }
            }}
            style={{ color: textColor }}
            className="w-full bg-transparent text-center text-[11px] opacity-80 outline-none"
          />
        </div>
      ) : (
        <div className="flex w-full flex-col items-center text-center">
          <span
            className={[
              'w-full leading-snug',
              fullText ? 'whitespace-normal break-words [overflow-wrap:anywhere]' : 'truncate',
              isRoot ? 'text-[14.5px] font-bold tracking-tight' : 'text-[13.5px] font-semibold',
            ].join(' ')}
          >
            {node.name}
          </span>
          {node.role && (
            <span
              className={[
                'mt-0.5 w-full text-[11px] opacity-75',
                fullText ? 'whitespace-normal break-words [overflow-wrap:anywhere]' : 'truncate',
              ].join(' ')}
            >
              {node.role}
            </span>
          )}
        </div>
      )}

      {/* Collapse / Expand subordinates badge */}
      {!isRoot && hasChildren && direction === 'TD' && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleCollapseUid(id);
          }}
          style={{ borderColor: border }}
          className="nodrag nopan absolute -bottom-3 left-1/2 flex h-5 min-w-[20px] -translate-x-1/2 items-center justify-center rounded-full border bg-[var(--mm-surface)] px-1 text-[10px] font-bold text-[var(--mm-text)] opacity-85 shadow-sm transition hover:scale-110 hover:opacity-100"
        >
          {collapsed ? `+${hiddenChildCount}` : '−'}
        </button>
      )}

      {!isRoot && hasChildren && direction === 'LR' && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleCollapseUid(id);
          }}
          style={{ borderColor: border }}
          className="nodrag nopan absolute -right-3 top-1/2 flex h-5 min-w-[20px] -translate-y-1/2 items-center justify-center rounded-full border bg-[var(--mm-surface)] px-1 text-[10px] font-bold text-[var(--mm-text)] opacity-85 shadow-sm transition hover:scale-110 hover:opacity-100"
        >
          {collapsed ? `+${hiddenChildCount}` : '−'}
        </button>
      )}
    </div>
  );
};

const nodeTypes = { orgNode: OrgChartNodeCard };

const OrgChartCanvasInner: React.FC<OrgChartCanvasProps> = ({
  ast,
  theme,
  collapsedUids,
  selectedNodeId,
  editingNodeId,
  searchQuery,
  fitViewTrigger,
  onNodesMeasured,
}) => {
  const { fitView } = useReactFlow();
  const lang = useAppStore((s) => s.lang);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setSelection = useAppStore((s) => s.setSelection);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const fullText = useAppStore((s) => s.fullTextLabels);

  const [dropTargetId, setDropTargetId] = useState<string | undefined>(undefined);
  const [draggingNodePos, setDraggingNodePos] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  const collapsedSet = useMemo(() => new Set(collapsedUids), [collapsedUids]);

  const layouted = useMemo(
    () => layoutOrgChart(ast, collapsedSet, theme, searchQuery, dropTargetId, fullText),
    [ast, collapsedSet, theme, searchQuery, dropTargetId, fullText],
  );

  useCenterOnSearchFocus(layouted.nodes);

  const nodes = useMemo(
    () =>
      layouted.nodes.map((n) => ({
        ...n,
        selected: n.id === selectedNodeId,
        position:
          draggingNodePos && draggingNodePos.id === n.id
            ? { x: draggingNodePos.x, y: draggingNodePos.y }
            : n.position,
        zIndex: draggingNodePos?.id === n.id ? 40 : 1,
      })),
    [layouted.nodes, selectedNodeId, draggingNodePos],
  );

  useEffect(() => {
    onNodesMeasured?.(layouted.nodes);
  }, [layouted.nodes, onNodesMeasured]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fitView({ padding: 0.16, duration: 240, maxZoom: 1.05 });
    }, 30);
    return () => clearTimeout(timer);
  }, [fitViewTrigger, ast.direction, fitView]);

  // Keyboard shortcuts for Org Chart (Tab: subordinate, Enter: peer, Shift+Tab: promote, Delete, F2, Arrows)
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

      const activeId = selectedNodeId ?? ast.root.id;
      const defaultName = lang === 'zh' ? '新成员' : 'New Member';
      const defaultRole = lang === 'zh' ? '职位' : 'Title';

      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        const { ast: nextAst, newNodeId } = addOrgChartChild(ast, activeId, defaultName, defaultRole);
        updateActiveCode(serializeOrgChart(nextAst), {
          selectNodeId: newNodeId,
          editingNodeId: newNodeId,
          expandUid: activeId,
        });
        return;
      }

      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        const nextAst = promoteOrgChartNode(ast, activeId);
        if (nextAst !== ast) {
          updateActiveCode(serializeOrgChart(nextAst), { selectNodeId: activeId });
        }
        return;
      }

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const { ast: nextAst, newNodeId } = addOrgChartSibling(
          ast,
          activeId,
          defaultName,
          defaultRole,
        );
        updateActiveCode(serializeOrgChart(nextAst), {
          selectNodeId: newNodeId,
          editingNodeId: newNodeId,
        });
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        setEditingNodeId(activeId);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeId === ast.root.id) return;
        e.preventDefault();
        const { ast: nextAst, nextSelectId } = deleteOrgChartNode(ast, activeId);
        updateActiveCode(serializeOrgChart(nextAst), { selectNodeId: nextSelectId });
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const found = findOrgChartNode(ast.root, activeId);
        if (!found) return;
        const isLR = ast.direction === 'LR';
        const prevSiblingKey = isLR ? 'ArrowUp' : 'ArrowLeft';
        const nextSiblingKey = isLR ? 'ArrowDown' : 'ArrowRight';
        const parentKey = isLR ? 'ArrowLeft' : 'ArrowUp';
        const childKey = isLR ? 'ArrowRight' : 'ArrowDown';

        if (e.key === prevSiblingKey && found.parent && found.index > 0) {
          e.preventDefault();
          setSelection({ nodeId: found.parent.children[found.index - 1].id });
        } else if (
          e.key === nextSiblingKey &&
          found.parent &&
          found.index < found.parent.children.length - 1
        ) {
          e.preventDefault();
          setSelection({ nodeId: found.parent.children[found.index + 1].id });
        } else if (e.key === childKey && found.node.children.length > 0) {
          e.preventDefault();
          setSelection({ nodeId: found.node.children[0].id });
        } else if (e.key === parentKey && found.parent) {
          e.preventDefault();
          setSelection({ nodeId: found.parent.id });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ast, selectedNodeId, editingNodeId, lang, updateActiveCode, setEditingNodeId, setSelection]);

  const findDropTarget = useCallback(
    (dragNode: Node): string | undefined => {
      const dragCenterX = dragNode.position.x + (dragNode.width ?? 160) / 2;
      const dragCenterY = dragNode.position.y + (dragNode.height ?? 60) / 2;
      const draggedInfo = findOrgChartNode(ast.root, dragNode.id);
      if (!draggedInfo) return undefined;

      let bestId: string | undefined;
      let bestDist = Infinity;

      for (const candidate of layouted.nodes) {
        if (candidate.id === dragNode.id) continue;
        if (isOrgChartDescendant(draggedInfo.node, candidate.id)) continue;

        const w = candidate.width ?? 160;
        const h = candidate.height ?? 60;
        const inside =
          dragCenterX >= candidate.position.x - 16 &&
          dragCenterX <= candidate.position.x + w + 16 &&
          dragCenterY >= candidate.position.y - 16 &&
          dragCenterY <= candidate.position.y + h + 16;

        if (inside) {
          const cx = candidate.position.x + w / 2;
          const cy = candidate.position.y + h / 2;
          const dist = Math.hypot(dragCenterX - cx, dragCenterY - cy);
          if (dist < bestDist) {
            bestDist = dist;
            bestId = candidate.id;
          }
        }
      }
      return bestId;
    },
    [ast.root, layouted.nodes],
  );

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      className="h-full w-full outline-none"
      style={{ backgroundColor: theme.canvasBg }}
    >
      <ReactFlow
        nodes={nodes}
        edges={layouted.edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.16, maxZoom: 1.05 }}
        panOnDrag
        zoomOnScroll
        nodesConnectable={false}
        onNodeClick={(_e, node) => {
          setSelection({ nodeId: node.id });
          containerRef.current?.focus();
        }}
        onPaneClick={() => {
          setSelection({});
          setEditingNodeId(undefined);
        }}
        onNodeDrag={(_e, node) => {
          if (node.id === ast.root.id) return;
          setDraggingNodePos({ id: node.id, x: node.position.x, y: node.position.y });
          setDropTargetId(findDropTarget(node));
        }}
        onNodeDragStop={(_e, node) => {
          const targetId = findDropTarget(node);
          setDraggingNodePos(null);
          setDropTargetId(undefined);
          if (targetId && node.id !== ast.root.id) {
            const nextAst = reparentOrgChartNode(ast, node.id, targetId);
            if (nextAst !== ast) {
              updateActiveCode(serializeOrgChart(nextAst), {
                selectNodeId: node.id,
                expandUid: targetId,
              });
            }
          }
        }}
        minZoom={0.2}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color={theme.dotColor} />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(n) => {
            const d = n.data as OrgChartFlowNodeData;
            return d?.depth === 0
              ? theme.rootFill
              : theme.branchPalette[(d?.branchIndex ?? 0) % theme.branchPalette.length].stroke;
          }}
          maskColor={theme.isDarkCanvas ? 'rgba(15, 23, 42, 0.7)' : 'rgba(241, 245, 249, 0.7)'}
        />
      </ReactFlow>
    </div>
  );
};

export const OrgChartCanvas: React.FC<OrgChartCanvasProps> = (props) => (
  <ReactFlowProvider>
    <OrgChartCanvasInner {...props} />
  </ReactFlowProvider>
);
