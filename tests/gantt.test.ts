import { describe, expect, it } from 'vitest';
import { parseGantt } from '@shared/mermaid/ganttParser';
import { serializeGantt } from '@shared/mermaid/ganttSerializer';
import {
  addDaysIso,
  addGanttSection,
  addGanttTask,
  deleteGanttSection,
  deleteGanttTask,
  moveGanttSection,
  moveGanttTaskOrder,
  resolveGanttSchedule,
  updateGanttMeta,
  updateGanttSection,
  updateGanttTask,
} from '@shared/mermaid/ganttOps';

describe('Gantt parser, serializer & AST ops', () => {
  const sample = `gantt
  title 项目排期计划
  dateFormat YYYY-MM-DD
  axisFormat %m/%d

  section 阶段一
    需求调研 :done, a1, 2026-01-01, 5d
    方案设计 :active, a2, after a1, 4d

  section 阶段二
    核心开发 :crit, b1, after a2, 7d
    正式发布 :milestone, m1, after b1, 0d`;

  it('parses metadata, sections, tasks, tags, dependencies, and resolves schedule dates', () => {
    const parsed = parseGantt(sample);
    expect(parsed.ok).toBe(true);
    const ast = parsed.ast!;
    expect(ast.title).toBe('项目排期计划');
    expect(ast.dateFormat).toBe('YYYY-MM-DD');
    expect(ast.axisFormat).toBe('%m/%d');
    expect(ast.sections).toHaveLength(2);
    expect(ast.tasks).toHaveLength(4);
    expect(ast.tasks[0].tags).toEqual(['done']);
    expect(ast.tasks[1].afterId).toBe('a1');
    expect(ast.tasks[3].tags).toEqual(['milestone']);

    const schedule = resolveGanttSchedule(ast);
    expect(schedule.byId.get('a1')?.startIso).toBe('2026-01-01');
    expect(schedule.byId.get('a1')?.endIso).toBe('2026-01-06');
    expect(schedule.byId.get('a2')?.startIso).toBe('2026-01-06');
    expect(schedule.byId.get('a2')?.endIso).toBe('2026-01-10');
    expect(schedule.byId.get('b1')?.startIso).toBe('2026-01-10');
    expect(schedule.byId.get('m1')?.isMilestone).toBe(true);
    expect(schedule.byId.get('m1')?.startIso).toBe('2026-01-17');
  });

  it('supports adding/updating/reordering/deleting sections and tasks with clean round-trips', () => {
    let ast = parseGantt(sample).ast!;

    ast = updateGanttMeta(ast, { title: '新版排期' });
    const addedSec = addGanttSection(ast, '阶段三');
    ast = addedSec.ast;
    expect(ast.sections).toHaveLength(3);

    ast = updateGanttSection(ast, addedSec.newSectionUid, '收尾阶段');
    const addedTask = addGanttTask(ast, {
      label: '复盘总结',
      sectionId: addedSec.newSectionUid,
    });
    ast = addedTask.ast;

    // Shift start date and resize duration
    const updated = updateGanttTask(ast, addedTask.newTaskUid, {
      startDate: addDaysIso('2026-01-17', 2),
      duration: '3d',
      tags: ['active'],
    });
    ast = updated.ast;

    // Reorder task inside section 1
    const movedTask = moveGanttTaskOrder(ast, ast.tasks[1].uid, 'up');
    ast = movedTask.ast;
    expect(ast.tasks[0].label).toBe('方案设计');

    // Reorder section
    const movedSec = moveGanttSection(ast, ast.sections[2].uid, 'up');
    ast = movedSec.ast;
    expect(ast.sections[1].title).toBe('收尾阶段');

    // Round-trip through serializer & parser
    const code = serializeGantt(ast);
    const reparsed = parseGantt(code);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.title).toBe('新版排期');
    expect(reparsed.ast!.sections.map((s) => s.title)).toEqual(['阶段一', '收尾阶段', '阶段二']);
    expect(reparsed.ast!.tasks.some((t) => t.label === '复盘总结' && t.startDate === '2026-01-19')).toBe(
      true,
    );

    // Delete task & section
    const delTask = deleteGanttTask(reparsed.ast!, reparsed.ast!.tasks[0].uid);
    expect(delTask.ast.tasks).toHaveLength(4);
    const delSec = deleteGanttSection(delTask.ast, delTask.ast.sections[1].uid);
    expect(delSec.sections).toHaveLength(2);
  });
});
