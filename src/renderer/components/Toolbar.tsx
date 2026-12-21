import React from 'react';
import {
  Box,
  CalendarRange,
  CirclePlus,
  CornerDownRight,
  Diamond,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Hash,
  HelpCircle,
  LayoutGrid,
  Maximize2,
  MessageSquarePlus,
  Moon,
  Palette,
  PanelLeft,
  Plus,
  Redo2,
  Save,
  Search,
  Sparkles,
  StickyNote,
  Sun,
  Undo2,
  UserPlus,
  Wand2,
  WrapText,
} from 'lucide-react';
import type { FlowchartDirection, MindmapLayoutMode, OrgChartDirection } from '@shared/types';
import { addMindmapChild, addMindmapSibling } from '@shared/mermaid/mindmapOps';
import { serializeMindmap } from '@shared/mermaid/mindmapSerializer';
import {
  addFlowchartNode,
  addFlowchartSubgraph,
  clearAllManualPositions,
  setFlowchartDirection,
} from '@shared/mermaid/flowchartOps';
import { serializeFlowchart } from '@shared/mermaid/flowchartSerializer';
import { addGanttSection, addGanttTask } from '@shared/mermaid/ganttOps';
import { serializeGantt } from '@shared/mermaid/ganttSerializer';
import {
  addSequenceMessage,
  addSequenceNote,
  addSequenceParticipant,
  toggleSequenceAutonumber,
} from '@shared/mermaid/sequenceOps';
import { serializeSequence } from '@shared/mermaid/sequenceSerializer';
import {
  addOrgChartChild,
  addOrgChartSibling,
  setOrgChartDirection,
} from '@shared/mermaid/orgchartOps';
import { serializeOrgChart } from '@shared/mermaid/orgchartSerializer';
import {
  addNetworkNode,
  clearAllNetworkManualPositions,
} from '@shared/mermaid/networkOps';
import { serializeNetwork } from '@shared/mermaid/networkSerializer';
import {
  computeNetworkPositions,
  measureNewNetworkNode,
  pickOpenPositionNear,
} from '../utils/networkLayout';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { getDict } from '../i18n';
import type { DiagramThemeId } from '../themes/themes';
import { DshToolbarControls } from './DshControls';

interface ToolbarProps {
  onOpenFile: () => void;
  onImportMarkdown: () => void;
  onSaveFile: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  onOpenFile,
  onImportMarkdown,
  onSaveFile,
}) => {
  const tab = useAppStore(getActiveTab);
  const lang = useAppStore((s) => s.lang);
  const darkMode = useAppStore((s) => s.darkMode);
  const diagramTheme = useAppStore((s) => s.diagramTheme);
  const codePaneVisible = useAppStore((s) => s.codePaneVisible);
  const mindmapLayout = useAppStore((s) => s.mindmapLayout);
  const viewMode = useAppStore((s) => s.viewMode);
  const fullTextLabels = useAppStore((s) => s.fullTextLabels);
  const findOpen = useAppStore((s) => s.findOpen);

  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const setLang = useAppStore((s) => s.setLang);
  const toggleDarkMode = useAppStore((s) => s.toggleDarkMode);
  const setDiagramTheme = useAppStore((s) => s.setDiagramTheme);
  const toggleCodePane = useAppStore((s) => s.toggleCodePane);
  const setMindmapLayout = useAppStore((s) => s.setMindmapLayout);
  const setViewMode = useAppStore((s) => s.setViewMode);
  const triggerFitView = useAppStore((s) => s.triggerFitView);
  const toggleFullTextLabels = useAppStore((s) => s.toggleFullTextLabels);
  const openFind = useAppStore((s) => s.openFind);
  const closeFind = useAppStore((s) => s.closeFind);
  const updateActiveCode = useAppStore((s) => s.updateActiveCode);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const setTemplateModalOpen = useAppStore((s) => s.setTemplateModalOpen);
  const setShortcutsModalOpen = useAppStore((s) => s.setShortcutsModalOpen);

  const dict = getDict(lang);
  const isMindmap = tab.detection.kind === 'mindmap';
  const isFlowchart = tab.detection.kind === 'flowchart';
  const isGantt = tab.detection.kind === 'gantt';
  const isSequence = tab.detection.kind === 'sequence';
  const isOrgChart = tab.detection.kind === 'orgchart';
  const isNetwork = tab.detection.kind === 'network';
  const isOther = tab.detection.kind === 'other';
  const supportsFullText = !isOther;

  const pinnedCount =
    isFlowchart && tab.flowchartAst
      ? tab.flowchartAst.nodes.filter((n) => Boolean(n.manualPosition)).length
      : 0;

  const btnCls =
    'inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-[var(--mm-text)] transition hover:bg-[var(--mm-surface-muted)] disabled:opacity-35 disabled:pointer-events-none';

  return (
    <div
      data-toolbar="main"
      className="flex h-11 shrink-0 items-center justify-between gap-1.5 overflow-x-auto border-b border-[var(--mm-border)] bg-[var(--mm-surface)] px-2.5"
    >
      {/* Left: File, History, Panel & Mode */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={toggleCodePane}
          title={`${dict.toolbar.codeToggle} (Cmd/Ctrl+\\)`}
          className={[
            btnCls,
            codePaneVisible ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent)]' : '',
          ].join(' ')}
        >
          <PanelLeft className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{dict.toolbar.codeToggle}</span>
        </button>

        <div className="mx-1 h-4 w-px bg-[var(--mm-border)]" />

        <button
          type="button"
          onClick={() => setTemplateModalOpen(true)}
          title={dict.toolbar.templates}
          className={btnCls}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{dict.toolbar.templates}</span>
        </button>

        <button
          type="button"
          onClick={onOpenFile}
          title={`${dict.toolbar.openMmd} (Cmd/Ctrl+O)`}
          className={btnCls}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">{dict.toolbar.open}</span>
        </button>

        <button
          type="button"
          onClick={onImportMarkdown}
          title={dict.toolbar.importMd}
          className={btnCls}
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">.md</span>
        </button>

        <button
          type="button"
          onClick={onSaveFile}
          title={`${dict.toolbar.save} (Cmd/Ctrl+S)`}
          className={btnCls}
        >
          <Save className="h-3.5 w-3.5" />
          <span className="hidden 2xl:inline">{dict.toolbar.save}</span>
        </button>

        <div className="mx-1 h-4 w-px bg-[var(--mm-border)]" />

        <button
          type="button"
          onClick={undo}
          disabled={tab.historyPast.length === 0}
          title={`${dict.toolbar.undo} (Cmd/Ctrl+Z)`}
          className={btnCls}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={tab.historyFuture.length === 0}
          title={`${dict.toolbar.redo} (Cmd/Ctrl+Shift+Z)`}
          className={btnCls}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Moved left of the view mode switch: Export, image / DSH send, compact display */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-toolbar-control="export"
          onClick={() => setExportModalOpen(true)}
          title={`${dict.toolbar.export} (Cmd/Ctrl+E)`}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 text-xs font-medium text-white shadow-xs transition hover:bg-blue-700"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{dict.toolbar.export}</span>
        </button>

        <DshToolbarControls />

        {supportsFullText && viewMode === 'visual' && (
          <button
            type="button"
            data-toolbar-control="full-text"
            onClick={toggleFullTextLabels}
            aria-pressed={fullTextLabels}
            title={fullTextLabels ? dict.toolbar.fullTextOnTip : dict.toolbar.fullTextOffTip}
            className={[
              btnCls,
              fullTextLabels ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent)]' : '',
            ].join(' ')}
          >
            <WrapText className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{dict.toolbar.fullText}</span>
          </button>
        )}
      </div>

      {/* Center: Diagram-Specific Visual Tools + View Mode Switch */}
      <div className="flex shrink-0 items-center gap-1">
        {!isOther && (
          <div className="flex items-center rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface-muted)] p-0.5 text-[11px]">
            <button
              type="button"
              data-toolbar-control="view-visual"
              onClick={() => setViewMode('visual')}
              className={[
                'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition',
                viewMode === 'visual'
                  ? 'bg-[var(--mm-surface)] text-[var(--mm-text)] shadow-xs'
                  : 'text-[var(--mm-text-muted)] hover:text-[var(--mm-text)]',
              ].join(' ')}
            >
              <Sparkles className="h-3 w-3" />
              {dict.toolbar.visualMode}
            </button>
            <button
              type="button"
              data-toolbar-control="view-preview"
              onClick={() => setViewMode('preview')}
              className={[
                'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition',
                viewMode === 'preview'
                  ? 'bg-[var(--mm-surface)] text-[var(--mm-text)] shadow-xs'
                  : 'text-[var(--mm-text-muted)] hover:text-[var(--mm-text)]',
              ].join(' ')}
            >
              <Eye className="h-3 w-3" />
              {dict.toolbar.previewMode}
            </button>
          </div>
        )}

        {/* Mindmap context actions */}
        {isMindmap && viewMode === 'visual' && tab.mindmapAst && (
          <>
            <button
              type="button"
              title={dict.toolbar.addChild}
              onClick={() => {
                const targetUid = tab.selectedNodeId ?? tab.mindmapAst!.root.uid;
                const { ast: next, newNodeUid, uidMap } = addMindmapChild(
                  tab.mindmapAst!,
                  targetUid,
                  lang === 'zh' ? '子主题' : 'Subtopic',
                );
                updateActiveCode(serializeMindmap(next), {
                  selectNodeId: newNodeUid,
                  editingNodeId: newNodeUid,
                  mindmapUidMap: uidMap,
                  expandUid: targetUid,
                });
              }}
              className={btnCls}
            >
              <CornerDownRight className="h-3.5 w-3.5 text-sky-500" />
              <span>{lang === 'zh' ? '子节点' : 'Child'}</span>
            </button>
            <button
              type="button"
              title={dict.toolbar.addSibling}
              onClick={() => {
                const targetUid = tab.selectedNodeId ?? tab.mindmapAst!.root.uid;
                const { ast: next, newNodeUid, uidMap } = addMindmapSibling(
                  tab.mindmapAst!,
                  targetUid,
                  lang === 'zh' ? '同级主题' : 'Topic',
                );
                updateActiveCode(serializeMindmap(next), {
                  selectNodeId: newNodeUid,
                  editingNodeId: newNodeUid,
                  mindmapUidMap: uidMap,
                });
              }}
              className={btnCls}
            >
              <Plus className="h-3.5 w-3.5 text-emerald-500" />
              <span>{lang === 'zh' ? '同级' : 'Sibling'}</span>
            </button>

            <select
              value={mindmapLayout}
              onChange={(e) => setMindmapLayout(e.target.value as MindmapLayoutMode)}
              className="h-7 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-1.5 text-xs text-[var(--mm-text)] outline-none"
            >
              <option value="right">{dict.toolbar.layoutRight}</option>
              <option value="balanced">{dict.toolbar.layoutBalanced}</option>
              <option value="down">{dict.toolbar.layoutDown}</option>
            </select>
          </>
        )}

        {/* Flowchart context actions */}
        {isFlowchart && viewMode === 'visual' && tab.flowchartAst && (
          <>
            <button
              type="button"
              title={dict.toolbar.addNode}
              onClick={() => {
                const { ast: next, newNodeId } = addFlowchartNode(tab.flowchartAst!, {
                  label: lang === 'zh' ? '新节点' : 'New Node',
                });
                updateActiveCode(serializeFlowchart(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                });
              }}
              className={btnCls}
            >
              <Plus className="h-3.5 w-3.5 text-sky-500" />
              <span>{lang === 'zh' ? '节点' : 'Node'}</span>
            </button>
            <button
              type="button"
              title={dict.toolbar.addSubgraph}
              onClick={() => {
                const attach = tab.selectedNodeId ? [tab.selectedNodeId] : [];
                const { ast: next } = addFlowchartSubgraph(
                  tab.flowchartAst!,
                  lang === 'zh' ? '新分组' : 'Subgraph',
                  attach,
                );
                updateActiveCode(serializeFlowchart(next));
              }}
              className={btnCls}
            >
              <Box className="h-3.5 w-3.5 text-violet-500" />
              <span>{lang === 'zh' ? '分组' : 'Group'}</span>
            </button>

            <select
              value={tab.flowchartAst.direction}
              onChange={(e) => {
                const next = setFlowchartDirection(
                  tab.flowchartAst!,
                  e.target.value as FlowchartDirection,
                );
                updateActiveCode(serializeFlowchart(next));
              }}
              className="h-7 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-1.5 text-xs text-[var(--mm-text)] outline-none"
            >
              <option value="TD">{dict.toolbar.dirTD}</option>
              <option value="LR">{dict.toolbar.dirLR}</option>
              <option value="BT">{dict.toolbar.dirBT}</option>
              <option value="RL">{dict.toolbar.dirRL}</option>
            </select>

            <button
              type="button"
              title={dict.toolbar.autoTidyTip}
              onClick={() => {
                const next = clearAllManualPositions(tab.flowchartAst!);
                updateActiveCode(serializeFlowchart(next));
                triggerFitView();
              }}
              className={[
                btnCls,
                pinnedCount > 0
                  ? 'border border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                  : '',
              ].join(' ')}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{dict.toolbar.autoTidy}</span>
            </button>
          </>
        )}

        {/* Gantt context actions */}
        {isGantt && viewMode === 'visual' && tab.ganttAst && (
          <>
            <button
              type="button"
              title={lang === 'zh' ? '新增阶段分组' : 'Add Section'}
              onClick={() => {
                const { ast: next, newSectionUid } = addGanttSection(
                  tab.ganttAst!,
                  lang === 'zh'
                    ? `阶段 ${tab.ganttAst!.sections.length + 1}`
                    : `Phase ${tab.ganttAst!.sections.length + 1}`,
                );
                updateActiveCode(serializeGantt(next), {
                  selectNodeId: newSectionUid,
                  editingNodeId: newSectionUid,
                });
              }}
              className={btnCls}
            >
              <FolderPlus className="h-3.5 w-3.5 text-violet-500" />
              <span>{lang === 'zh' ? '阶段' : 'Section'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '新增任务 (Enter)' : 'Add Task (Enter)'}
              onClick={() => {
                const isSec = tab.selectedNodeId?.startsWith('gs_');
                const { ast: next, newTaskUid } = addGanttTask(tab.ganttAst!, {
                  label: lang === 'zh' ? '新任务' : 'New Task',
                  sectionId: isSec ? tab.selectedNodeId : undefined,
                  afterTaskUid: !isSec ? tab.selectedNodeId : undefined,
                });
                updateActiveCode(serializeGantt(next), {
                  selectNodeId: newTaskUid,
                  editingNodeId: newTaskUid,
                });
              }}
              className={btnCls}
            >
              <CalendarRange className="h-3.5 w-3.5 text-sky-500" />
              <span>{lang === 'zh' ? '任务' : 'Task'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '新增里程碑' : 'Add Milestone'}
              onClick={() => {
                const isSec = tab.selectedNodeId?.startsWith('gs_');
                const { ast: next, newTaskUid } = addGanttTask(tab.ganttAst!, {
                  label: lang === 'zh' ? '关键里程碑' : 'Milestone',
                  sectionId: isSec ? tab.selectedNodeId : undefined,
                  afterTaskUid: !isSec ? tab.selectedNodeId : undefined,
                  milestone: true,
                });
                updateActiveCode(serializeGantt(next), {
                  selectNodeId: newTaskUid,
                  editingNodeId: newTaskUid,
                });
              }}
              className={btnCls}
            >
              <Diamond className="h-3.5 w-3.5 text-amber-500" />
              <span>{lang === 'zh' ? '里程碑' : 'Milestone'}</span>
            </button>
          </>
        )}

        {/* Sequence context actions */}
        {isSequence && viewMode === 'visual' && tab.sequenceAst && (
          <>
            <button
              type="button"
              title={lang === 'zh' ? '添加角色' : 'Add Participant'}
              onClick={() => {
                const { ast: next, newParticipantUid } = addSequenceParticipant(tab.sequenceAst!, {
                  alias:
                    lang === 'zh'
                      ? `角色 ${tab.sequenceAst!.participants.length + 1}`
                      : `Actor ${tab.sequenceAst!.participants.length + 1}`,
                });
                updateActiveCode(serializeSequence(next), {
                  selectNodeId: newParticipantUid,
                  editingNodeId: newParticipantUid,
                });
              }}
              className={btnCls}
            >
              <UserPlus className="h-3.5 w-3.5 text-sky-500" />
              <span>{lang === 'zh' ? '角色' : 'Actor'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '添加消息 (Enter)' : 'Add Message (Enter)'}
              onClick={() => {
                const afterItemUid = tab.selectedNodeId?.startsWith('si_')
                  ? tab.selectedNodeId
                  : undefined;
                const { ast: next, newItemUid } = addSequenceMessage(tab.sequenceAst!, {
                  text: lang === 'zh' ? '新消息' : 'New message',
                  afterItemUid,
                });
                updateActiveCode(serializeSequence(next), {
                  selectNodeId: newItemUid,
                  editingNodeId: newItemUid,
                });
              }}
              className={btnCls}
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-emerald-500" />
              <span>{lang === 'zh' ? '消息' : 'Message'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '添加备注' : 'Add Note'}
              onClick={() => {
                const afterItemUid = tab.selectedNodeId?.startsWith('si_')
                  ? tab.selectedNodeId
                  : undefined;
                const { ast: next, newItemUid } = addSequenceNote(tab.sequenceAst!, {
                  text: lang === 'zh' ? '备注说明' : 'Note',
                  afterItemUid,
                });
                updateActiveCode(serializeSequence(next), {
                  selectNodeId: newItemUid,
                  editingNodeId: newItemUid,
                });
              }}
              className={btnCls}
            >
              <StickyNote className="h-3.5 w-3.5 text-amber-500" />
              <span>{lang === 'zh' ? '备注' : 'Note'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '切换自动编号 (autonumber)' : 'Toggle Autonumber'}
              onClick={() => {
                const next = toggleSequenceAutonumber(tab.sequenceAst!);
                updateActiveCode(serializeSequence(next));
              }}
              className={[
                btnCls,
                tab.sequenceAst.autonumber
                  ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent)]'
                  : '',
              ].join(' ')}
            >
              <Hash className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '自动编号' : 'Number'}</span>
            </button>
          </>
        )}

        {/* Org Chart context actions */}
        {isOrgChart && viewMode === 'visual' && tab.orgchartAst && (
          <>
            <button
              type="button"
              title={lang === 'zh' ? '添加下级 (Tab)' : 'Add Subordinate (Tab)'}
              onClick={() => {
                const targetId = tab.selectedNodeId ?? tab.orgchartAst!.root.id;
                const { ast: next, newNodeId } = addOrgChartChild(
                  tab.orgchartAst!,
                  targetId,
                  lang === 'zh' ? '新成员' : 'New Member',
                  lang === 'zh' ? '职位' : 'Title',
                );
                updateActiveCode(serializeOrgChart(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                  expandUid: targetId,
                });
              }}
              className={btnCls}
            >
              <CornerDownRight className="h-3.5 w-3.5 text-sky-500" />
              <span>{lang === 'zh' ? '下级' : 'Subordinate'}</span>
            </button>
            <button
              type="button"
              title={lang === 'zh' ? '添加同级 (Enter)' : 'Add Peer (Enter)'}
              onClick={() => {
                const targetId = tab.selectedNodeId ?? tab.orgchartAst!.root.id;
                const { ast: next, newNodeId } = addOrgChartSibling(
                  tab.orgchartAst!,
                  targetId,
                  lang === 'zh' ? '新成员' : 'New Member',
                  lang === 'zh' ? '职位' : 'Title',
                );
                updateActiveCode(serializeOrgChart(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                });
              }}
              className={btnCls}
            >
              <Plus className="h-3.5 w-3.5 text-emerald-500" />
              <span>{lang === 'zh' ? '同级' : 'Peer'}</span>
            </button>

            <select
              value={tab.orgchartAst.direction}
              onChange={(e) => {
                const next = setOrgChartDirection(
                  tab.orgchartAst!,
                  e.target.value as OrgChartDirection,
                );
                updateActiveCode(serializeOrgChart(next));
              }}
              className="h-7 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-1.5 text-xs text-[var(--mm-text)] outline-none"
            >
              <option value="TD">{lang === 'zh' ? '纵向架构 (TD)' : 'Top → Down (TD)'}</option>
              <option value="LR">{lang === 'zh' ? '横向架构 (LR)' : 'Left → Right (LR)'}</option>
            </select>
          </>
        )}

        {/* Network / Concept Graph context actions */}
        {isNetwork && viewMode === 'visual' && tab.networkAst && (
          <>
            <button
              type="button"
              title={lang === 'zh' ? '新增节点 (Tab 或双击画布)' : 'Add Node (Tab or double-click canvas)'}
              onClick={() => {
                const ast = tab.networkAst!;
                const anchorId = tab.selectedNodeId;
                const label = lang === 'zh' ? '新概念' : 'New Idea';
                const newNodeDims = measureNewNetworkNode(label, fullTextLabels);
                const positions = computeNetworkPositions(ast, false, fullTextLabels);
                const pos = anchorId
                  ? pickOpenPositionNear(ast, anchorId, positions, newNodeDims, fullTextLabels)
                  : ast.nodes[0]
                    ? pickOpenPositionNear(ast, ast.nodes[0].id, positions, newNodeDims, fullTextLabels)
                    : { x: 200, y: 200 };
                const { ast: next, newNodeId } = addNetworkNode(ast, {
                  label,
                  position: pos,
                  connectFromId: anchorId,
                  edgeStyle: 'line',
                });
                updateActiveCode(serializeNetwork(next), {
                  selectNodeId: newNodeId,
                  editingNodeId: newNodeId,
                });
              }}
              className={btnCls}
            >
              <CirclePlus className="h-3.5 w-3.5 text-teal-500" />
              <span>{lang === 'zh' ? '节点' : 'Node'}</span>
            </button>

            <button
              type="button"
              title={lang === 'zh' ? '按拓扑关系自动整理有机排布' : 'Auto-arrange organic network layout'}
              onClick={() => {
                const next = clearAllNetworkManualPositions(tab.networkAst!);
                updateActiveCode(serializeNetwork(next));
                triggerFitView();
              }}
              className={btnCls}
            >
              <Wand2 className="h-3.5 w-3.5 text-sky-500" />
              <span>{dict.toolbar.autoTidy}</span>
            </button>
          </>
        )}
      </div>

      {/* Right: Search, Theme, UI Controls */}
      <div className="flex shrink-0 items-center gap-1">
        {!isOther && viewMode === 'visual' && (
          <button
            type="button"
            onClick={findOpen ? closeFind : openFind}
            title={`${dict.find.title} (Cmd/Ctrl+F)`}
            className={[
              btnCls,
              findOpen ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent)]' : '',
            ].join(' ')}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{dict.find.button}</span>
          </button>
        )}

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-bg)] px-1.5">
          <Palette className="h-3.5 w-3.5 text-[var(--mm-text-muted)]" />
          <select
            value={diagramTheme}
            onChange={(e) => setDiagramTheme(e.target.value as DiagramThemeId)}
            aria-label={dict.toolbar.theme}
            className="h-7 bg-transparent text-xs text-[var(--mm-text)] outline-none"
          >
            <option value="clean-light">{dict.themes['clean-light']}</option>
            <option value="modern-dark">{dict.themes['modern-dark']}</option>
            <option value="ocean-blue">{dict.themes['ocean-blue']}</option>
            <option value="warm-paper">{dict.themes['warm-paper']}</option>
          </select>
        </div>

        <button
          type="button"
          onClick={triggerFitView}
          title={`${dict.toolbar.fitView} (Cmd/Ctrl+0)`}
          className={btnCls}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-0.5 h-4 w-px bg-[var(--mm-border)]" />

        <button
          type="button"
          onClick={toggleDarkMode}
          title={dict.toolbar.darkMode}
          className={btnCls}
        >
          {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          className="inline-flex h-7 items-center rounded-lg border border-[var(--mm-border)] px-2 text-[11px] font-semibold text-[var(--mm-text)] hover:bg-[var(--mm-surface-muted)]"
        >
          {dict.toolbar.langSwitch}
        </button>

        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          title={`${dict.toolbar.shortcuts} (Cmd/Ctrl+/)`}
          className={btnCls}
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
