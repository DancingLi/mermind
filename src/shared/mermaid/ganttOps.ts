import type { GanttAST, GanttSection, GanttTask, GanttTaskTag } from '../types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function parseIsoDate(raw?: string): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const utc = Date.UTC(y, mo, d);
  return Number.isFinite(utc) ? utc : null;
}

export function formatIsoDate(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = parseIsoDate(isoDate) ?? Date.UTC(2026, 0, 1);
  return formatIsoDate(base + Math.round(days) * MS_PER_DAY);
}

export function diffDays(startMs: number, endMs: number): number {
  return Math.round((endMs - startMs) / MS_PER_DAY);
}

export function parseDurationDays(duration?: string): number {
  if (!duration) return 3;
  const m = duration.trim().match(/^(\d+(?:\.\d+)?)([dhwm])$/i);
  if (!m) return 3;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'w') return Math.max(0, Math.round(val * 7));
  if (unit === 'h') return Math.max(0, val / 24);
  if (unit === 'm') return Math.max(0, val / (24 * 60));
  return Math.max(0, Math.round(val));
}

export interface ResolvedGanttTask {
  task: GanttTask;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  durationDays: number;
  isMilestone: boolean;
}

export interface ResolvedGanttSchedule {
  tasks: ResolvedGanttTask[];
  byUid: Map<string, ResolvedGanttTask>;
  byId: Map<string, ResolvedGanttTask>;
  minMs: number;
  maxMs: number;
  totalDays: number;
}

export function resolveGanttSchedule(ast: GanttAST): ResolvedGanttSchedule {
  const defaultAnchor = Date.UTC(2026, 0, 1);
  const taskById = new Map<string, GanttTask>();
  for (const t of ast.tasks) {
    if (t.id) taskById.set(t.id, t);
  }

  const resolvedByUid = new Map<string, ResolvedGanttTask>();
  const resolvedById = new Map<string, ResolvedGanttTask>();
  const visiting = new Set<string>();

  let lastEndMs = defaultAnchor;

  const resolveOne = (task: GanttTask): ResolvedGanttTask => {
    const cached = resolvedByUid.get(task.uid);
    if (cached) return cached;

    if (visiting.has(task.uid)) {
      const startMs = lastEndMs;
      const isMilestone = task.tags.includes('milestone');
      const dur = isMilestone ? 0 : Math.max(1, parseDurationDays(task.duration));
      const endMs = startMs + dur * MS_PER_DAY;
      return {
        task,
        startMs,
        endMs,
        startIso: formatIsoDate(startMs),
        endIso: formatIsoDate(endMs),
        durationDays: dur,
        isMilestone,
      };
    }

    visiting.add(task.uid);

    let startMs: number;
    if (task.afterId && taskById.has(task.afterId)) {
      const dep = resolveOne(taskById.get(task.afterId)!);
      startMs = dep.endMs;
    } else {
      const explicitStart = parseIsoDate(task.startDate);
      startMs = explicitStart ?? lastEndMs;
    }

    const isMilestone = task.tags.includes('milestone');
    let endMs: number;
    let durationDays: number;

    const explicitEnd = parseIsoDate(task.endDate);
    if (explicitEnd !== null && explicitEnd >= startMs) {
      endMs = explicitEnd;
      durationDays = Math.max(isMilestone ? 0 : 1, diffDays(startMs, endMs));
    } else {
      const parsedDays = parseDurationDays(task.duration);
      durationDays = isMilestone ? 0 : Math.max(1, Math.round(parsedDays));
      endMs = startMs + durationDays * MS_PER_DAY;
    }

    visiting.delete(task.uid);

    const item: ResolvedGanttTask = {
      task,
      startMs,
      endMs,
      startIso: formatIsoDate(startMs),
      endIso: formatIsoDate(endMs),
      durationDays,
      isMilestone,
    };

    resolvedByUid.set(task.uid, item);
    if (task.id) resolvedById.set(task.id, item);
    lastEndMs = Math.max(endMs, startMs);
    return item;
  };

  const resolvedList = ast.tasks.map((t) => resolveOne(t));

  let minMs = defaultAnchor;
  let maxMs = defaultAnchor + 14 * MS_PER_DAY;
  if (resolvedList.length > 0) {
    minMs = Math.min(...resolvedList.map((r) => r.startMs));
    maxMs = Math.max(...resolvedList.map((r) => Math.max(r.endMs, r.startMs + MS_PER_DAY)));
  }

  // Pad 1 day before and 3 days after for comfortable dragging & milestones
  const paddedMin = minMs - MS_PER_DAY;
  const paddedMax = maxMs + 3 * MS_PER_DAY;
  const totalDays = Math.max(10, diffDays(paddedMin, paddedMax));

  return {
    tasks: resolvedList,
    byUid: resolvedByUid,
    byId: resolvedById,
    minMs: paddedMin,
    maxMs: paddedMin + totalDays * MS_PER_DAY,
    totalDays,
  };
}

export function cloneGanttAST(ast: GanttAST): GanttAST {
  return {
    ...ast,
    leadingLines: [...ast.leadingLines],
    sections: ast.sections.map((s) => ({ ...s })),
    tasks: ast.tasks.map((t) => ({ ...t, tags: [...t.tags] })),
    extraLines: [...ast.extraLines],
    warnings: ast.warnings.map((w) => ({ ...w })),
  };
}

function reindexGanttUids(ast: GanttAST): {
  sectionMap: Map<string, string>;
  taskMap: Map<string, string>;
} {
  const sectionMap = new Map<string, string>();
  const taskMap = new Map<string, string>();

  ast.sections.forEach((s, idx) => {
    const nextUid = `gs_${idx + 1}`;
    sectionMap.set(s.uid, nextUid);
    s.uid = nextUid;
  });

  // Remap every task's sectionId once before grouping so tasks are never duplicated
  for (const t of ast.tasks) {
    if (t.sectionId) {
      t.sectionId = sectionMap.get(t.sectionId);
    }
  }

  // Order tasks the same way serializeGantt writes them (unsectioned first, then by section order)
  const ordered: GanttTask[] = [];
  for (const t of ast.tasks) {
    if (!t.sectionId) ordered.push(t);
  }
  for (const s of ast.sections) {
    for (const t of ast.tasks) {
      if (t.sectionId === s.uid) {
        ordered.push(t);
      }
    }
  }
  ast.tasks = ordered;

  ast.tasks.forEach((t, idx) => {
    const nextUid = `gt_${idx + 1}`;
    taskMap.set(t.uid, nextUid);
    t.uid = nextUid;
  });

  return { sectionMap, taskMap };
}

function generateNextTaskId(ast: GanttAST, prefix = 't'): string {
  const used = new Set(ast.tasks.map((t) => t.id).filter(Boolean));
  let i = ast.tasks.length + 1;
  while (used.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function updateGanttMeta(
  ast: GanttAST,
  patch: Partial<Pick<GanttAST, 'title' | 'dateFormat' | 'axisFormat' | 'excludes'>>,
): GanttAST {
  const next = cloneGanttAST(ast);
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.dateFormat !== undefined) next.dateFormat = patch.dateFormat;
  if (patch.axisFormat !== undefined) next.axisFormat = patch.axisFormat || undefined;
  if (patch.excludes !== undefined) next.excludes = patch.excludes || undefined;
  return next;
}

export function addGanttSection(
  ast: GanttAST,
  title: string,
): { ast: GanttAST; newSectionUid: string } {
  const next = cloneGanttAST(ast);
  const sentinel = '__gs_new__';
  next.sections.push({ uid: sentinel, title });
  const { sectionMap } = reindexGanttUids(next);
  return { ast: next, newSectionUid: sectionMap.get(sentinel) ?? `gs_${next.sections.length}` };
}

export function updateGanttSection(ast: GanttAST, sectionUid: string, title: string): GanttAST {
  const next = cloneGanttAST(ast);
  const sec = next.sections.find((s) => s.uid === sectionUid);
  if (!sec) return ast;
  sec.title = title;
  return next;
}

export function moveGanttSection(
  ast: GanttAST,
  sectionUid: string,
  direction: 'up' | 'down',
): { ast: GanttAST; newSectionUid: string } {
  const next = cloneGanttAST(ast);
  const idx = next.sections.findIndex((s) => s.uid === sectionUid);
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || targetIdx < 0 || targetIdx >= next.sections.length) {
    return { ast, newSectionUid: sectionUid };
  }
  const [item] = next.sections.splice(idx, 1);
  next.sections.splice(targetIdx, 0, item);
  const { sectionMap } = reindexGanttUids(next);
  return { ast: next, newSectionUid: sectionMap.get(sectionUid) ?? sectionUid };
}

export function deleteGanttSection(ast: GanttAST, sectionUid: string): GanttAST {
  const next = cloneGanttAST(ast);
  next.sections = next.sections.filter((s) => s.uid !== sectionUid);
  next.tasks = next.tasks.filter((t) => t.sectionId !== sectionUid);
  reindexGanttUids(next);
  return next;
}

export function addGanttTask(
  ast: GanttAST,
  options: {
    label: string;
    sectionId?: string;
    afterTaskUid?: string;
    milestone?: boolean;
  },
): { ast: GanttAST; newTaskUid: string } {
  const next = cloneGanttAST(ast);
  const schedule = resolveGanttSchedule(ast);

  let targetSectionId = options.sectionId;
  let insertAfterIndex = -1;
  let defaultStartIso = formatIsoDate(Date.UTC(2026, 0, 1));
  let defaultAfterId: string | undefined;

  if (options.afterTaskUid) {
    const refIdx = next.tasks.findIndex((t) => t.uid === options.afterTaskUid);
    if (refIdx >= 0) {
      insertAfterIndex = refIdx;
      const refTask = next.tasks[refIdx];
      targetSectionId = targetSectionId ?? refTask.sectionId;
      const resolvedRef = schedule.byUid.get(refTask.uid);
      if (refTask.id) {
        defaultAfterId = refTask.id;
      } else if (resolvedRef) {
        defaultStartIso = resolvedRef.endIso;
      }
    }
  } else if (targetSectionId) {
    const secTasks = next.tasks.filter((t) => t.sectionId === targetSectionId);
    const lastSecTask = secTasks[secTasks.length - 1];
    if (lastSecTask) {
      insertAfterIndex = next.tasks.findIndex((t) => t.uid === lastSecTask.uid);
      const resolvedLast = schedule.byUid.get(lastSecTask.uid);
      if (lastSecTask.id) {
        defaultAfterId = lastSecTask.id;
      } else if (resolvedLast) {
        defaultStartIso = resolvedLast.endIso;
      }
    }
  } else if (next.sections.length > 0) {
    targetSectionId = next.sections[next.sections.length - 1].uid;
    const lastTask = next.tasks[next.tasks.length - 1];
    if (lastTask) {
      const resolvedLast = schedule.byUid.get(lastTask.uid);
      if (lastTask.id) defaultAfterId = lastTask.id;
      else if (resolvedLast) defaultStartIso = resolvedLast.endIso;
    }
  } else if (next.tasks.length > 0) {
    const lastTask = next.tasks[next.tasks.length - 1];
    const resolvedLast = schedule.byUid.get(lastTask.uid);
    if (lastTask.id) defaultAfterId = lastTask.id;
    else if (resolvedLast) defaultStartIso = resolvedLast.endIso;
  }

  const sentinel = '__gt_new__';
  const newTask: GanttTask = {
    uid: sentinel,
    id: generateNextTaskId(next, options.milestone ? 'm' : 't'),
    label: options.label,
    sectionId: targetSectionId,
    tags: options.milestone ? ['milestone'] : [],
    afterId: defaultAfterId,
    startDate: defaultAfterId ? undefined : defaultStartIso,
    duration: options.milestone ? '0d' : '4d',
  };

  if (insertAfterIndex >= 0) {
    next.tasks.splice(insertAfterIndex + 1, 0, newTask);
  } else {
    next.tasks.push(newTask);
  }

  const { taskMap } = reindexGanttUids(next);
  return { ast: next, newTaskUid: taskMap.get(sentinel) ?? `gt_${next.tasks.length}` };
}

export function updateGanttTask(
  ast: GanttAST,
  taskUid: string,
  patch: Partial<{
    label: string;
    id: string;
    sectionId: string | undefined;
    tags: GanttTaskTag[];
    startDate: string | undefined;
    afterId: string | undefined;
    duration: string;
    endDate: string | undefined;
  }>,
): { ast: GanttAST; nextTaskUid: string } {
  const next = cloneGanttAST(ast);
  const task = next.tasks.find((t) => t.uid === taskUid);
  if (!task) return { ast, nextTaskUid: taskUid };

  const oldId = task.id;
  if (patch.label !== undefined) task.label = patch.label;
  if (patch.id !== undefined) {
    const cleanId = patch.id.replace(/[^A-Za-z0-9_-]/g, '');
    task.id = cleanId || undefined;
    if (oldId && cleanId && oldId !== cleanId) {
      for (const other of next.tasks) {
        if (other.afterId === oldId) other.afterId = cleanId;
      }
    }
  }
  if ('sectionId' in patch) task.sectionId = patch.sectionId || undefined;
  if (patch.tags !== undefined) task.tags = [...patch.tags];
  if ('afterId' in patch) {
    task.afterId = patch.afterId || undefined;
    if (task.afterId) task.startDate = undefined;
  }
  if ('startDate' in patch) {
    task.startDate = patch.startDate || undefined;
    if (task.startDate) task.afterId = undefined;
  }
  if (patch.duration !== undefined) {
    task.duration = patch.duration;
    if (patch.duration) task.endDate = undefined;
  }
  if ('endDate' in patch) {
    task.endDate = patch.endDate || undefined;
  }

  const { taskMap } = reindexGanttUids(next);
  return { ast: next, nextTaskUid: taskMap.get(taskUid) ?? taskUid };
}

export function moveGanttTaskOrder(
  ast: GanttAST,
  taskUid: string,
  direction: 'up' | 'down',
): { ast: GanttAST; nextTaskUid: string } {
  const next = cloneGanttAST(ast);
  const task = next.tasks.find((t) => t.uid === taskUid);
  if (!task) return { ast, nextTaskUid: taskUid };

  const sameSecIndices: number[] = [];
  next.tasks.forEach((t, idx) => {
    if (t.sectionId === task.sectionId) sameSecIndices.push(idx);
  });

  const posInSec = sameSecIndices.findIndex((i) => next.tasks[i].uid === taskUid);
  const targetPos = direction === 'up' ? posInSec - 1 : posInSec + 1;
  if (posInSec === -1 || targetPos < 0 || targetPos >= sameSecIndices.length) {
    return { ast, nextTaskUid: taskUid };
  }

  const a = sameSecIndices[posInSec];
  const b = sameSecIndices[targetPos];
  const tmp = next.tasks[a];
  next.tasks[a] = next.tasks[b];
  next.tasks[b] = tmp;

  const { taskMap } = reindexGanttUids(next);
  return { ast: next, nextTaskUid: taskMap.get(taskUid) ?? taskUid };
}

export function deleteGanttTask(
  ast: GanttAST,
  taskUid: string,
): { ast: GanttAST; nextSelectUid?: string } {
  const next = cloneGanttAST(ast);
  const idx = next.tasks.findIndex((t) => t.uid === taskUid);
  if (idx === -1) return { ast, nextSelectUid: undefined };

  const removed = next.tasks[idx];
  const schedule = resolveGanttSchedule(ast);

  // If other tasks depended on the removed task via `after <id>`, convert their start to concrete date
  if (removed.id) {
    const resolvedRemoved = schedule.byUid.get(removed.uid);
    for (const t of next.tasks) {
      if (t.afterId === removed.id) {
        t.afterId = undefined;
        t.startDate = resolvedRemoved?.endIso ?? formatIsoDate(Date.UTC(2026, 0, 1));
      }
    }
  }

  next.tasks.splice(idx, 1);
  const neighbor = next.tasks[Math.max(0, idx - 1)];
  const rawNext = neighbor?.uid;
  const { taskMap } = reindexGanttUids(next);

  return {
    ast: next,
    nextSelectUid: rawNext ? taskMap.get(rawNext) : undefined,
  };
}

export function findGanttSection(ast: GanttAST, uid?: string): GanttSection | undefined {
  if (!uid) return undefined;
  return ast.sections.find((s) => s.uid === uid);
}

export function findGanttTask(ast: GanttAST, uid?: string): GanttTask | undefined {
  if (!uid) return undefined;
  return ast.tasks.find((t) => t.uid === uid);
}
