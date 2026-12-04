import type {
  GanttAST,
  GanttSection,
  GanttTask,
  GanttTaskTag,
  ParseDiagnostic,
  ParseResult,
} from '../types';

const KNOWN_TAGS = new Set<GanttTaskTag>(['done', 'active', 'crit', 'milestone']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DURATION_RE = /^\d+(?:\.\d+)?[dhwm]$/i;

export function parseGantt(code: string): ParseResult<GanttAST> {
  const rawLines = code.replace(/\r\n/g, '\n').split('\n');
  const leadingLines: string[] = [];
  const warnings: ParseDiagnostic[] = [];

  let headerIdx = -1;
  let inFrontmatter = false;
  let inInitBlock = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      leadingLines.push(line);
      continue;
    }
    if (inFrontmatter) {
      leadingLines.push(line);
      if (trimmed === '---') inFrontmatter = false;
      continue;
    }
    if (inInitBlock) {
      leadingLines.push(line);
      if (trimmed.includes('}%%')) inInitBlock = false;
      continue;
    }
    if (trimmed.startsWith('%%{')) {
      leadingLines.push(line);
      if (!trimmed.includes('}%%')) inInitBlock = true;
      continue;
    }
    if (!trimmed || trimmed.startsWith('%%')) {
      leadingLines.push(line);
      continue;
    }

    if (/^gantt\b/i.test(trimmed)) {
      headerIdx = i;
      break;
    }

    return {
      ok: false,
      error: {
        line: i + 1,
        message: 'Expected "gantt" declaration header',
        severity: 'error',
      },
    };
  }

  if (headerIdx === -1) {
    return {
      ok: false,
      error: {
        line: 1,
        message: 'Missing "gantt" header',
        severity: 'error',
      },
    };
  }

  let title = '';
  let dateFormat = 'YYYY-MM-DD';
  let axisFormat: string | undefined;
  let excludes: string | undefined;
  let todayMarker: string | undefined;
  const sections: GanttSection[] = [];
  const tasks: GanttTask[] = [];
  const extraLines: string[] = [];

  let currentSectionUid: string | undefined;
  let sectionSeq = 0;
  let taskSeq = 0;

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    const lineNumber = i + 1;

    if (!trimmed) continue;
    if (trimmed.startsWith('%%')) {
      extraLines.push(trimmed);
      continue;
    }

    const titleMatch = trimmed.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = titleMatch[1].trim();
      continue;
    }

    const dfMatch = trimmed.match(/^dateFormat\s+(.+)$/i);
    if (dfMatch) {
      dateFormat = dfMatch[1].trim();
      continue;
    }

    const afMatch = trimmed.match(/^axisFormat\s+(.+)$/i);
    if (afMatch) {
      axisFormat = afMatch[1].trim();
      continue;
    }

    const exMatch = trimmed.match(/^excludes\s+(.+)$/i);
    if (exMatch) {
      excludes = exMatch[1].trim();
      continue;
    }

    const tmMatch = trimmed.match(/^todayMarker\s+(.+)$/i);
    if (tmMatch) {
      todayMarker = tmMatch[1].trim();
      continue;
    }

    const secMatch = trimmed.match(/^section\s+(.+)$/i);
    if (secMatch) {
      const uid = `gs_${++sectionSeq}`;
      sections.push({
        uid,
        title: secMatch[1].trim(),
        lineNumber,
      });
      currentSectionUid = uid;
      continue;
    }

    // Parse task line: "<label> : <metadata>"
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0) {
      const label = trimmed.slice(0, colonIdx).trim();
      const metaRaw = trimmed.slice(colonIdx + 1).trim();
      const tokens = metaRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const tags: GanttTaskTag[] = [];
      let id: string | undefined;
      let startDate: string | undefined;
      let afterId: string | undefined;
      let duration = '3d';
      let endDate: string | undefined;

      const remaining: string[] = [];
      for (const tok of tokens) {
        const lower = tok.toLowerCase() as GanttTaskTag;
        if (KNOWN_TAGS.has(lower)) {
          if (!tags.includes(lower)) tags.push(lower);
        } else {
          remaining.push(tok);
        }
      }

      const datesFound: string[] = [];
      for (const tok of remaining) {
        const afterMatch = tok.match(/^after\s+([A-Za-z0-9_-]+)/i);
        if (afterMatch) {
          afterId = afterMatch[1];
        } else if (ISO_DATE_RE.test(tok)) {
          datesFound.push(tok);
        } else if (DURATION_RE.test(tok)) {
          duration = tok.toLowerCase();
        } else if (!id) {
          id = tok;
        }
      }

      if (datesFound.length >= 2) {
        startDate = datesFound[0];
        endDate = datesFound[1];
        duration = '';
      } else if (datesFound.length === 1) {
        if (afterId) {
          endDate = datesFound[0];
          duration = '';
        } else {
          startDate = datesFound[0];
        }
      }

      if (tags.includes('milestone') && !endDate && !tokens.some((t) => DURATION_RE.test(t))) {
        duration = '0d';
      }

      tasks.push({
        uid: `gt_${++taskSeq}`,
        id,
        label,
        sectionId: currentSectionUid,
        tags,
        startDate,
        afterId,
        duration,
        endDate,
        lineNumber,
      });
      continue;
    }

    // Preserve unrecognized directives (tickInterval, weekday, click, etc.)
    extraLines.push(trimmed);
  }

  return {
    ok: true,
    ast: {
      kind: 'gantt',
      leadingLines,
      title,
      dateFormat,
      axisFormat,
      excludes,
      todayMarker,
      sections,
      tasks,
      extraLines,
      warnings,
    },
  };
}
