import type { GanttAST, GanttTask } from '../types';

function formatTaskLine(task: GanttTask): string {
  const parts: string[] = [];
  for (const tag of task.tags) {
    parts.push(tag);
  }
  if (task.id) {
    parts.push(task.id);
  }
  if (task.afterId) {
    parts.push(`after ${task.afterId}`);
  } else if (task.startDate) {
    parts.push(task.startDate);
  }
  if (task.endDate) {
    parts.push(task.endDate);
  } else if (task.duration) {
    parts.push(task.duration);
  } else {
    parts.push(task.tags.includes('milestone') ? '0d' : '3d');
  }
  const safeLabel = task.label.replace(/:/g, '：').trim() || '未命名任务';
  return `    ${safeLabel} :${parts.join(', ')}`;
}

export function serializeGantt(ast: GanttAST): string {
  const lines: string[] = [];

  for (const l of ast.leadingLines) {
    lines.push(l);
  }

  lines.push('gantt');
  if (ast.title.trim()) {
    lines.push(`  title ${ast.title.trim()}`);
  }
  lines.push(`  dateFormat ${ast.dateFormat || 'YYYY-MM-DD'}`);
  if (ast.axisFormat) {
    lines.push(`  axisFormat ${ast.axisFormat}`);
  }
  if (ast.excludes) {
    lines.push(`  excludes ${ast.excludes}`);
  }
  if (ast.todayMarker) {
    lines.push(`  todayMarker ${ast.todayMarker}`);
  }

  // Unsectioned tasks (if any)
  const unsectioned = ast.tasks.filter((t) => !t.sectionId);
  if (unsectioned.length > 0) {
    lines.push('');
    for (const task of unsectioned) {
      lines.push(formatTaskLine(task).slice(2));
    }
  }

  // Sectioned tasks
  for (const section of ast.sections) {
    lines.push('');
    lines.push(`  section ${section.title.trim() || '阶段'}`);
    const secTasks = ast.tasks.filter((t) => t.sectionId === section.uid);
    for (const task of secTasks) {
      lines.push(formatTaskLine(task));
    }
  }

  if (ast.extraLines.length > 0) {
    lines.push('');
    for (const extra of ast.extraLines) {
      lines.push(`  ${extra}`);
    }
  }

  return lines.join('\n') + '\n';
}
