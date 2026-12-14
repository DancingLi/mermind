import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useInternalNode,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type FinalConnectionState,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import type { NetworkAST, NetworkNodeShape } from '@shared/types';
import {
  addNetworkEdge,
  addNetworkNode,
  deleteNetworkEdge,
  deleteNetworkNode,
  setNetworkNodePosition,
  updateNetworkEdge,
  updateNetworkNode,
} from '@shared/mermaid/networkOps';
import { serializeNetwork } from '@shared/mermaid/networkSerializer';
import type { DiagramTheme } from '../themes/themes';
import {
  getNetworkPerimeterPoint,
  layoutNetwork,
  measureNewNetworkNode,
  pickOpenPositionNear,
  type NetworkRFEdgeData,
  type NetworkRFNodeData,
} from '../utils/networkLayout';
import { useAppStore } from '../store/useAppStore';
import { useCenterOnSearchFocus } from '../utils/useSearchFocus';

interface NetworkCanvasProps {
  ast: NetworkAST;
  theme: DiagramTheme;
  selectedNodeId?: string;
  selectedEdgeId?: string;
  editingNodeId?: string;
  searchQuery: string;
  fitViewTrigger: number;
  onNodesMeasured?: (nodes: Node[]) => void;
}

interface NetworkEditContextValue {
  editingEdgeId?: string;
  setEditingEdgeId: (id?: string) => void;
}

const NetworkEditContext = createContext<NetworkEditContextValue>({
  editingEdgeId: undefined,
  setEditingEdgeId: () => {},
});

function getShapeBorderRadius(shape: NetworkNodeShape): string {
  switch (shape) {
    case 'rect':
      return 'rounded-lg';
    case 'rounded':
      return 'rounded-2xl';
    case 'oval':
    case 'circle':
    default:
      return 'rounded-full';
  }
}

const NetworkNodeCard: React.FC<NodeProps<Node<NetworkRFNodeData>>> = ({
  id,
  data,
  selected,
}) => {
  const { node, theme, isSearchMatch, fullText, textBoxW } = data;
  const activeTab = useAppStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);

  const connection = useConnection();
  const isDropEligible = Boolean(connection.inProgress && connection.fromNode?.id !== id);

  const isEditing = activeTab?.editingNodeId === id;
  const [draft, setDraft] = useState(node.label);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevLabelRef = useRef(node.label);
  const wasEditingRef = useRef(isEditing);

  if (prevLabelRef.current !== node.label || (!wasEditingRef.current && isEditing)) {
    prevLabelRef.current = node.label;
    if (draft !== node.label) setDraft(node.label);
  }
  wasEditingRef.current = isEditing;

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const commitEdit = () => {
    const trimmed = draft.trim();
    if (activeTab?.networkAst && trimmed && trimmed !== node.label) {
      const nextAst = updateNetworkNode(activeTab.networkAst, id, { label: trimmed });
      updateActiveCode(serializeNetwork(nextAst), { selectNodeId: id });
    } else {
      setEditingNodeId(undefined);
    }
  };

  const isLarge = node.size === 'lg';
  const isSmall = node.size === 'sm';

  const defaultBg = isLarge
    ? theme.isDarkCanvas
      ? '#162544'
      : '#eff6ff'
    : theme.flowNodeFill;
  const bg = node.style?.fill ?? defaultBg;
  const border = node.style?.stroke ?? theme.flowNodeStroke;
  const textColor = node.style?.color ?? theme.flowNodeText;

  const radiusCls = getShapeBorderRadius(node.shape);
  const textSizeCls = isLarge
    ? 'text-[14px] font-semibold'
    : isSmall
      ? 'text-[11.5px] font-medium'
      : 'text-[13px] font-medium';

  const handleClass = [
    '!h-2.5 !w-2.5 !border-2 !border-[var(--mm-surface)] !bg-sky-500 transition-opacity',
    selected ? 'opacity-90' : 'opacity-0 group-hover:opacity-100',
  ].join(' ');

  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditingNodeId(id);
      }}
      className="group relative h-full w-full"
    >
      {/* 4 subtle perimeter source handles so user can drag out a line from any direction */}
      <Handle id="top" type="source" position={Position.Top} className={handleClass} />
      <Handle id="right" type="source" position={Position.Right} className={handleClass} />
      <Handle id="bottom" type="source" position={Position.Bottom} className={handleClass} />
      <Handle id="left" type="source" position={Position.Left} className={handleClass} />

      {/* Full-surface invisible target handle active ONLY while dragging a connection from another node */}
      <Handle
        id="drop-target"
        type="target"
        position={Position.Top}
        isConnectableStart={false}
        style={{
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          height: '100%',
          transform: 'none',
          background: 'transparent',
          border: 'none',
          borderRadius: 'inherit',
          zIndex: isDropEligible ? 30 : -1,
          pointerEvents: isDropEligible ? 'all' : 'none',
        }}
      />

      <div
        style={{
          backgroundColor: bg,
          borderColor: selected ? '#0ea5e9' : border,
          color: textColor,
          borderWidth: isLarge ? 2.6 : 2,
        }}
        className={[
          'flex h-full w-full items-center justify-center border-solid px-3 py-2 text-center shadow-xs transition-all',
          radiusCls,
          selected ? 'ring-4 ring-sky-400/25 shadow-md' : 'hover:shadow-md',
          isSearchMatch ? 'ring-2 ring-amber-400 ring-offset-2' : '',
          isDropEligible ? 'hover:ring-3 hover:ring-sky-400/70' : '',
        ].join(' ')}
      >
        {isEditing ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraft(node.label);
                setEditingNodeId(undefined);
              }
            }}
            style={{ color: textColor }}
            className={`nodrag nopan w-full bg-transparent text-center outline-none ${textSizeCls}`}
          />
        ) : (
          <span
            style={fullText ? { maxWidth: textBoxW } : undefined}
            className={[
              'break-words leading-snug',
              fullText ? 'whitespace-normal [overflow-wrap:anywhere]' : 'line-clamp-2',
              textSizeCls,
            ].join(' ')}
          >
            {node.label}
          </span>
        )}
      </div>
    </div>
  );
};

const NetworkFloatingEdge: React.FC<EdgeProps<Edge<NetworkRFEdgeData>>> = ({
  id,
  source,
  target,
  selected,
  style,
  markerEnd,
  markerStart,
  data,
}) => {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  const activeTab = useAppStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const lang = useAppStore((s) => s.lang);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setSelection = useAppStore((s) => s.setSelection);
  const { editingEdgeId, setEditingEdgeId } = useContext(NetworkEditContext);

  const isEditing = editingEdgeId === id;
  const currentLabel = data?.edge.label ?? '';
  const [draft, setDraft] = useState(currentLabel);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevLabelRef = useRef(currentLabel);
  const wasEditingRef = useRef(isEditing);

  if (prevLabelRef.current !== currentLabel || (!wasEditingRef.current && isEditing)) {
    prevLabelRef.current = currentLabel;
    if (draft !== currentLabel) setDraft(currentLabel);
  }
  wasEditingRef.current = isEditing;

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  if (!sourceNode || !targetNode || !data) {
    return null;
  }

  const sw = sourceNode.measured?.width ?? sourceNode.width ?? 82;
  const sh = sourceNode.measured?.height ?? sourceNode.height ?? 82;
  const tw = targetNode.measured?.width ?? targetNode.width ?? 82;
  const th = targetNode.measured?.height ?? targetNode.height ?? 82;

  const sc = {
    x: sourceNode.internals.positionAbsolute.x + sw / 2,
    y: sourceNode.internals.positionAbsolute.y + sh / 2,
  };
  const tc = {
    x: targetNode.internals.positionAbsolute.x + tw / 2,
    y: targetNode.internals.positionAbsolute.y + th / 2,
  };

  const srcShape = ((sourceNode.data as NetworkRFNodeData | undefined)?.node?.shape ??
    'circle') as NetworkNodeShape;
  const tgtShape = ((targetNode.data as NetworkRFNodeData | undefined)?.node?.shape ??
    'circle') as NetworkNodeShape;

  const curveOffset = data.curveOffset ?? 0;

  let path = '';
  let labelX = (sc.x + tc.x) / 2;
  let labelY = (sc.y + tc.y) / 2;

  if (Math.abs(curveOffset) < 0.5) {
    const p1 = getNetworkPerimeterPoint(sc, { w: sw, h: sh }, srcShape, tc, 1.5);
    const p2 = getNetworkPerimeterPoint(tc, { w: tw, h: th }, tgtShape, sc, 1.5);
    path = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
    labelX = (p1.x + p2.x) / 2;
    labelY = (p1.y + p2.y) / 2;
  } else {
    const dx = tc.x - sc.x;
    const dy = tc.y - sc.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / dist;
    const ny = dx / dist;
    const ctrl = {
      x: (sc.x + tc.x) / 2 + nx * curveOffset,
      y: (sc.y + tc.y) / 2 + ny * curveOffset,
    };
    const p1 = getNetworkPerimeterPoint(sc, { w: sw, h: sh }, srcShape, ctrl, 1.5);
    const p2 = getNetworkPerimeterPoint(tc, { w: tw, h: th }, tgtShape, ctrl, 1.5);
    path = `M ${p1.x} ${p1.y} Q ${ctrl.x} ${ctrl.y} ${p2.x} ${p2.y}`;
    labelX = 0.25 * p1.x + 0.5 * ctrl.x + 0.25 * p2.x;
    labelY = 0.25 * p1.y + 0.5 * ctrl.y + 0.25 * p2.y;
  }

  const commitEdgeLabel = () => {
    const nextLabel = draft.trim() || undefined;
    if (activeTab?.networkAst && nextLabel !== (data.edge.label ?? undefined)) {
      const nextAst = updateNetworkEdge(activeTab.networkAst, id, { label: nextLabel });
      updateActiveCode(serializeNetwork(nextAst));
    }
    setEditingEdgeId(undefined);
  };

  const strokeColor = selected ? '#0ea5e9' : ((style?.stroke as string) ?? data.theme.flowEdgeColor);
  const strokeWidth = selected ? 3.2 : ((style?.strokeWidth as number) ?? 2.1);

  return (
    <>
      {/* Wide transparent hit area for easy clicking and double-clicking */}
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="react-flow__edge-interaction cursor-pointer"
        onDoubleClick={(e) => {
          e.stopPropagation();
          setSelection({ edgeId: id });
          setEditingEdgeId(id);
        }}
      />
      <path
        id={id}
        d={path}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeDasharray={style?.strokeDasharray}
        strokeLinecap="round"
        markerEnd={markerEnd}
        markerStart={markerStart}
        className="pointer-events-none transition-colors"
      />

      {(isEditing || Boolean(currentLabel) || selected) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan z-20"
            onClick={(e) => {
              e.stopPropagation();
              setSelection({ edgeId: id });
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelection({ edgeId: id });
              setEditingEdgeId(id);
            }}
          >
            {isEditing ? (
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitEdgeLabel}
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    commitEdgeLabel();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setDraft(currentLabel);
                    setEditingEdgeId(undefined);
                  }
                }}
                placeholder={lang === 'zh' ? '输入连线文字...' : 'Edge label...'}
                style={{
                  backgroundColor: data.theme.canvasBg,
                  color: data.theme.flowNodeText,
                }}
                className="min-w-[96px] max-w-[180px] rounded-md border border-sky-500 px-2 py-0.5 text-center text-xs font-medium shadow-sm outline-none"
              />
            ) : currentLabel ? (
              <div
                style={{
                  backgroundColor: data.theme.canvasBg,
                  color: selected ? '#0284c7' : data.theme.flowNodeText,
                  borderColor: selected ? '#0ea5e9' : 'transparent',
                }}
                title={lang === 'zh' ? '双击编辑连线文字' : 'Double-click to edit label'}
                className={[
                  'cursor-pointer rounded-md border px-2 py-0.5 text-xs font-medium leading-tight transition',
                  selected ? 'shadow-xs' : 'hover:border-[var(--mm-border)]',
                ].join(' ')}
              >
                {currentLabel}
              </div>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingEdgeId(id);
                }}
                style={{ backgroundColor: data.theme.canvasBg }}
                className="rounded-full border border-dashed border-sky-400/80 px-2 py-0.5 text-[10px] font-medium text-sky-600 shadow-xs hover:border-sky-500 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/60"
              >
                {lang === 'zh' ? '+ 标注文字' : '+ Label'}
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

const nodeTypes = {
  networkNode: NetworkNodeCard,
};

const edgeTypes = {
  floatingEdge: NetworkFloatingEdge,
};

const NetworkCanvasInner: React.FC<NetworkCanvasProps> = ({
  ast,
  theme,
  selectedNodeId,
  selectedEdgeId,
  editingNodeId,
  searchQuery,
  fitViewTrigger,
  onNodesMeasured,
}) => {
  const { fitView, screenToFlowPosition } = useReactFlow();
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setSelection = useAppStore((s) => s.setSelection);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const lang = useAppStore((s) => s.lang);
  const fullText = useAppStore((s) => s.fullTextLabels);

  const [draggingPos, setDraggingPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasFittedInitial = useRef(false);

  const layouted = useMemo(
    () => layoutNetwork(ast, theme, searchQuery, fullText),
    [ast, theme, searchQuery, fullText],
  );
  const newNodeLabel = lang === 'zh' ? '新概念' : 'New Idea';
  const newNodeDims = useMemo(() => measureNewNetworkNode(newNodeLabel, fullText), [newNodeLabel, fullText]);

  useCenterOnSearchFocus(layouted.nodes);

  const nodes = useMemo(
    () =>
      layouted.nodes.map((n) => ({
        ...n,
        selected: n.id === selectedNodeId,
        position:
          draggingPos && draggingPos.id === n.id
            ? { x: draggingPos.x, y: draggingPos.y }
            : n.position,
      })),
    [layouted.nodes, selectedNodeId, draggingPos],
  );

  const edges = useMemo(
    () =>
      layouted.edges.map((e) => ({
        ...e,
        selected: e.id === selectedEdgeId,
      })),
    [layouted.edges, selectedEdgeId],
  );

  useEffect(() => {
    onNodesMeasured?.(nodes);
  }, [nodes, onNodesMeasured]);

  useEffect(() => {
    if (!hasFittedInitial.current) {
      hasFittedInitial.current = true;
      const t = setTimeout(() => fitView({ padding: 0.2, duration: 240, maxZoom: 1.1 }), 40);
      return () => clearTimeout(t);
    }
  }, [fitView]);

  useEffect(() => {
    if (fitViewTrigger > 0) {
      void fitView({ padding: 0.2, duration: 240, maxZoom: 1.1 });
    }
  }, [fitViewTrigger, fitView]);

  // Clear inline edge editor if user switches selection away from that edge
  useEffect(() => {
    if (editingEdgeId && selectedEdgeId !== editingEdgeId) {
      setEditingEdgeId(undefined);
    }
  }, [selectedEdgeId, editingEdgeId]);

  // Keyboard shortcuts: Tab (add connected node), Enter (edit edge label or add connected node), F2, Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        target.closest('.cm-editor')
      ) {
        return;
      }
      if (editingNodeId || editingEdgeId) return;

      if (e.key === 'F2') {
        if (selectedEdgeId) {
          e.preventDefault();
          setEditingEdgeId(selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          setEditingNodeId(selectedNodeId);
        }
        return;
      }

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (selectedEdgeId) {
          e.preventDefault();
          setEditingEdgeId(selectedEdgeId);
          return;
        }
        if (selectedNodeId) {
          e.preventDefault();
          const pos = pickOpenPositionNear(ast, selectedNodeId, layouted.positions, newNodeDims, fullText);
          const { ast: nextAst, newNodeId } = addNetworkNode(ast, {
            label: newNodeLabel,
            position: pos,
            connectFromId: selectedNodeId,
            edgeStyle: 'line',
          });
          updateActiveCode(serializeNetwork(nextAst), {
            selectNodeId: newNodeId,
            editingNodeId: newNodeId,
          });
          return;
        }
      }

      if (e.key === 'Tab' && !e.shiftKey) {
        const anchorId = selectedNodeId ?? ast.nodes[0]?.id;
        if (!anchorId) return;
        e.preventDefault();
        const pos = pickOpenPositionNear(ast, anchorId, layouted.positions, newNodeDims, fullText);
        const { ast: nextAst, newNodeId } = addNetworkNode(ast, {
          label: newNodeLabel,
          position: pos,
          connectFromId: anchorId,
          edgeStyle: 'line',
        });
        updateActiveCode(serializeNetwork(nextAst), {
          selectNodeId: newNodeId,
          editingNodeId: newNodeId,
        });
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEdgeId) {
          e.preventDefault();
          const nextAst = deleteNetworkEdge(ast, selectedEdgeId);
          updateActiveCode(serializeNetwork(nextAst), { clearSelection: true });
        } else if (selectedNodeId) {
          e.preventDefault();
          const { ast: nextAst, nextSelectId } = deleteNetworkNode(ast, selectedNodeId);
          updateActiveCode(serializeNetwork(nextAst), {
            selectNodeId: nextSelectId,
            clearSelection: !nextSelectId,
          });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    ast,
    layouted.positions,
    selectedNodeId,
    selectedEdgeId,
    editingNodeId,
    editingEdgeId,
    newNodeLabel,
    newNodeDims,
    fullText,
    updateActiveCode,
    setEditingNodeId,
  ]);

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target || connection.source === connection.target) return;
      const { ast: nextAst, newEdgeId } = addNetworkEdge(ast, connection.source, connection.target, {
        edgeStyle: 'line',
      });
      if (nextAst !== ast) {
        updateActiveCode(serializeNetwork(nextAst));
        if (newEdgeId) setSelection({ edgeId: newEdgeId });
      }
    },
    [ast, updateActiveCode, setSelection],
  );

  // Dragging a connection handle out onto blank canvas spawns + links a new node right where released!
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      if (connectionState.isValid || !connectionState.fromNode) return;
      const target = event.target as HTMLElement | null;
      if (
        !target ||
        !target.closest('.react-flow') ||
        target.closest('.react-flow__node, .react-flow__controls, .react-flow__minimap, button, input')
      ) {
        return;
      }

      const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
      if (!pt) return;

      const flowPos = screenToFlowPosition({ x: pt.clientX, y: pt.clientY });
      const fromId = connectionState.fromNode.id;
      const fromPos = connectionState.fromNode.internals.positionAbsolute;
      const fromW = connectionState.fromNode.measured?.width ?? 82;
      const fromH = connectionState.fromNode.measured?.height ?? 82;
      const fromCenter = { x: fromPos.x + fromW / 2, y: fromPos.y + fromH / 2 };

      // Ignore accidental short taps near the node rim
      if (Math.hypot(flowPos.x - fromCenter.x, flowPos.y - fromCenter.y) < Math.max(fromW, fromH) / 2 + 28) {
        return;
      }

      const { ast: nextAst, newNodeId } = addNetworkNode(ast, {
        label: newNodeLabel,
        position: { x: Math.round(flowPos.x - newNodeDims.w / 2), y: Math.round(flowPos.y - newNodeDims.h / 2) },
        connectFromId: fromId,
        edgeStyle: 'line',
      });
      updateActiveCode(serializeNetwork(nextAst), {
        selectNodeId: newNodeId,
        editingNodeId: newNodeId,
      });
    },
    [ast, newNodeLabel, newNodeDims, screenToFlowPosition, updateActiveCode],
  );

  const handlePaneDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.classList.contains('react-flow__pane')) return;
      const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const { ast: nextAst, newNodeId } = addNetworkNode(ast, {
        label: newNodeLabel,
        position: { x: Math.round(flowPos.x - newNodeDims.w / 2), y: Math.round(flowPos.y - newNodeDims.h / 2) },
      });
      updateActiveCode(serializeNetwork(nextAst), {
        selectNodeId: newNodeId,
        editingNodeId: newNodeId,
      });
    },
    [ast, newNodeLabel, newNodeDims, screenToFlowPosition, updateActiveCode],
  );

  const ctxValue = useMemo(
    () => ({ editingEdgeId, setEditingEdgeId }),
    [editingEdgeId],
  );

  return (
    <NetworkEditContext.Provider value={ctxValue}>
      <div
        ref={containerRef}
        tabIndex={0}
        onDoubleClick={handlePaneDoubleClick}
        className="h-full w-full outline-none"
        style={{ backgroundColor: theme.canvasBg }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          connectionLineType={ConnectionLineType.Straight}
          connectionLineStyle={{
            stroke: '#0ea5e9',
            strokeWidth: 2.2,
            strokeDasharray: '5 4',
          }}
          fitView
          fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }}
          panOnDrag
          zoomOnScroll
          zoomOnDoubleClick={false}
          onConnect={handleConnect}
          onConnectEnd={handleConnectEnd}
          onNodeClick={(_e, node) => {
            setEditingEdgeId(undefined);
            setSelection({ nodeId: node.id });
            containerRef.current?.focus();
          }}
          onEdgeClick={(_e, edge) => {
            setEditingNodeId(undefined);
            setSelection({ edgeId: edge.id });
            containerRef.current?.focus();
          }}
          onPaneClick={() => {
            setSelection({});
            setEditingNodeId(undefined);
            setEditingEdgeId(undefined);
          }}
          onNodeDrag={(_e, node) => {
            setDraggingPos({ id: node.id, x: node.position.x, y: node.position.y });
          }}
          onNodeDragStop={(_e, node) => {
            setDraggingPos(null);
            const nextAst = setNetworkNodePosition(ast, node.id, node.position);
            updateActiveCode(serializeNetwork(nextAst), { selectNodeId: node.id });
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
              const d = n.data as NetworkRFNodeData;
              return d?.node.style?.stroke ?? theme.flowNodeStroke;
            }}
            maskColor={theme.isDarkCanvas ? 'rgba(15, 23, 42, 0.7)' : 'rgba(241, 245, 249, 0.7)'}
          />
        </ReactFlow>
      </div>
    </NetworkEditContext.Provider>
  );
};

export const NetworkCanvas: React.FC<NetworkCanvasProps> = (props) => (
  <ReactFlowProvider>
    <NetworkCanvasInner {...props} />
  </ReactFlowProvider>
);
