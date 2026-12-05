import type {
  FlowchartDirection,
  NetworkAST,
  NetworkEdge,
  NetworkEdgeStyle,
  NetworkNode,
  NetworkNodeShape,
  NetworkNodeSize,
  NodeVisualStyle,
  ParseDiagnostic,
  ParseResult,
} from '../types';

function normalizeDirection(raw?: string): FlowchartDirection {
  const up = (raw ?? 'TD').toUpperCase();
  if (up === 'TB' || up === 'TD') return 'TD';
  if (up === 'LR' || up === 'RL' || up === 'BT') return up;
  return 'TD';
}

function unquote(s: string): string {
  const trimmed = s.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseStyleProps(raw: string): NodeVisualStyle {
  const style: NodeVisualStyle = {};
  for (const part of raw.split(',')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!val) continue;
    if (key === 'fill') style.fill = val;
    else if (key === 'stroke') style.stroke = val;
    else if (key === 'color') style.color = val;
    else if (key === 'stroke-width') style.strokeWidth = val;
  }
  return style;
}

interface ParsedNodeExpr {
  id: string;
  label?: string;
  shape?: NetworkNodeShape;
  explicit: boolean;
}

function parseNodeExpr(rawToken: string): ParsedNodeExpr | null {
  const token = rawToken.trim();
  if (!token) return null;

  const idMatch = token.match(/^([A-Za-z0-9_.-]+)([\s\S]*)$/);
  if (!idMatch) return null;
  const id = idMatch[1];
  const rest = idMatch[2].trim();

  if (!rest) {
    return { id, explicit: false };
  }

  const shapeMatchers: Array<{ shape: NetworkNodeShape; re: RegExp }> = [
    { shape: 'circle', re: /^\(\(([\s\S]*)\)\)$/ },
    { shape: 'oval', re: /^\(\[([\s\S]*)\]\)$/ },
    { shape: 'rounded', re: /^\(([\s\S]*)\)$/ },
    { shape: 'rect', re: /^\[([\s\S]*)\]$/ },
  ];

  for (const { shape, re } of shapeMatchers) {
    const m = rest.match(re);
    if (m) {
      return {
        id,
        label: unquote(m[1]),
        shape,
        explicit: true,
      };
    }
  }

  // Fallback for other Mermaid flowchart shapes (e.g. {Diamond}, {{Hex}})
  const fallback = rest.match(/^(?:\{\{([\s\S]*)\}\}|\{([\s\S]*)\}|\[\[([\s\S]*)\]\]|\[\(([\s\S]*)\)\])$/);
  if (fallback) {
    const label = unquote(fallback[1] ?? fallback[2] ?? fallback[3] ?? fallback[4] ?? '');
    return { id, label, shape: 'circle', explicit: true };
  }

  return null;
}

interface EdgeOpMatch {
  start: number;
  end: number;
  edgeStyle: NetworkEdgeStyle;
  label?: string;
}

function findNextEdgeOperator(line: string, fromIdx: number): EdgeOpMatch | null {
  let inQuotes = false;
  let sqDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = fromIdx; i < line.length; i++) {
    const ch = line[i];

    if (ch === '"' && line[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;

    if (ch === '[') {
      sqDepth++;
      continue;
    }
    if (ch === ']' && sqDepth > 0) {
      sqDepth--;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      continue;
    }

    if (sqDepth > 0 || parenDepth > 0 || braceDepth > 0) continue;

    const sub = line.slice(i);

    // 1. Inline text edge syntax: -- text --- | -- text --> | -. text .- | -. text .-> | == text === | == text ==>
    const inlineLine = sub.match(/^--\s+([^->|]+?)\s+---+(?!>)/);
    if (inlineLine) {
      return {
        start: i,
        end: i + inlineLine[0].length,
        edgeStyle: 'line',
        label: unquote(inlineLine[1]),
      };
    }
    const inlineArrow = sub.match(/^--\s+([^->|]+?)\s+--+[>ox]/);
    if (inlineArrow) {
      return {
        start: i,
        end: i + inlineArrow[0].length,
        edgeStyle: 'arrow',
        label: unquote(inlineArrow[1]),
      };
    }
    const inlineDottedLine = sub.match(/^-\.\s*([^\n]+?)\s*\.-(?!>)/);
    if (inlineDottedLine) {
      return {
        start: i,
        end: i + inlineDottedLine[0].length,
        edgeStyle: 'dotted-line',
        label: unquote(inlineDottedLine[1]),
      };
    }
    const inlineDottedArrow = sub.match(/^-\.\s*([^\n]+?)\s*\.->/);
    if (inlineDottedArrow) {
      return {
        start: i,
        end: i + inlineDottedArrow[0].length,
        edgeStyle: 'dotted-arrow',
        label: unquote(inlineDottedArrow[1]),
      };
    }
    const inlineThickLine = sub.match(/^==\s+([^=>|]+?)\s+===+(?!>)/);
    if (inlineThickLine) {
      return {
        start: i,
        end: i + inlineThickLine[0].length,
        edgeStyle: 'thick-line',
        label: unquote(inlineThickLine[1]),
      };
    }
    const inlineThickArrow = sub.match(/^==\s+([^=>|]+?)\s+==+>/);
    if (inlineThickArrow) {
      return {
        start: i,
        end: i + inlineThickArrow[0].length,
        edgeStyle: 'thick-arrow',
        label: unquote(inlineThickArrow[1]),
      };
    }

    // 2. Standard edge operators with optional |label|
    const opPatterns: Array<{ style: NetworkEdgeStyle; re: RegExp }> = [
      { style: 'bi-arrow', re: /^<--+[>](?:\s*\|([^|]*)\|)?/ },
      { style: 'dotted-arrow', re: /^-\.+->(?:\s*\|([^|]*)\|)?/ },
      { style: 'dotted-line', re: /^-\.+-(?!>)(?:\s*\|([^|]*)\|)?/ },
      { style: 'thick-arrow', re: /^==+>(?:\s*\|([^|]*)\|)?/ },
      { style: 'thick-line', re: /^===+(?!>)(?:\s*\|([^|]*)\|)?/ },
      { style: 'arrow', re: /^--+[>ox](?:\s*\|([^|]*)\|)?/ },
      { style: 'line', re: /^---+(?!>)(?:\s*\|([^|]*)\|)?/ },
    ];

    for (const { style, re } of opPatterns) {
      const m = sub.match(re);
      if (m) {
        return {
          start: i,
          end: i + m[0].length,
          edgeStyle: style,
          label: m[1] !== undefined ? unquote(m[1]) : undefined,
        };
      }
    }
  }

  return null;
}

function splitTopLevelByAmpersand(segment: string): string[] {
  const parts: string[] = [];
  let inQuotes = false;
  let sq = 0;
  let paren = 0;
  let brace = 0;
  let start = 0;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === '"' && segment[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === '[') sq++;
    else if (ch === ']' && sq > 0) sq--;
    else if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === '{') brace++;
    else if (ch === '}' && brace > 0) brace--;
    else if (ch === '&' && sq === 0 && paren === 0 && brace === 0) {
      parts.push(segment.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = segment.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitStatements(line: string): string[] {
  const out: string[] = [];
  let inQuotes = false;
  let sq = 0;
  let paren = 0;
  let brace = 0;
  let start = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === '[') sq++;
    else if (ch === ']' && sq > 0) sq--;
    else if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === '{') brace++;
    else if (ch === '}' && brace > 0) brace--;
    else if (ch === ';' && sq === 0 && paren === 0 && brace === 0) {
      const part = line.slice(start, i).trim();
      if (part) out.push(part);
      start = i + 1;
    }
  }
  const tail = line.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

export function parseNetwork(code: string): ParseResult<NetworkAST> {
  const rawLines = code.replace(/\r\n/g, '\n').split('\n');
  const leadingLines: string[] = [];
  const warnings: ParseDiagnostic[] = [];

  let headerIdx = -1;
  let keyword: 'graph' | 'flowchart' = 'graph';
  let direction: FlowchartDirection = 'TD';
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
    if (/^%%\s*@network\b/i.test(trimmed)) {
      continue;
    }
    if (!trimmed || trimmed.startsWith('%%')) {
      leadingLines.push(line);
      continue;
    }

    const headerMatch = trimmed.match(/^(flowchart|graph)(?:\s+(TD|TB|BT|RL|LR))?\b/i);
    if (headerMatch) {
      keyword = headerMatch[1].toLowerCase() === 'flowchart' ? 'flowchart' : 'graph';
      direction = normalizeDirection(headerMatch[2]);
      headerIdx = i;
      break;
    }

    return {
      ok: false,
      error: {
        line: i + 1,
        message: 'Expected "graph TD" or "flowchart TD" declaration for network graph',
        severity: 'error',
      },
    };
  }

  if (headerIdx === -1) {
    return {
      ok: false,
      error: {
        line: 1,
        message: 'Missing graph/flowchart header in network diagram',
        severity: 'error',
      },
    };
  }

  const nodes: NetworkNode[] = [];
  const nodeMap = new Map<string, NetworkNode>();
  const edges: NetworkEdge[] = [];
  const extraLines: string[] = [];
  const pendingPositions = new Map<string, { x: number; y: number }>();
  const pendingSizes = new Map<string, NetworkNodeSize>();
  const pendingStyles = new Map<string, NodeVisualStyle>();
  const pendingLinkStyles = new Map<number, string>();

  let edgeSeq = 0;

  const upsertNode = (parsed: ParsedNodeExpr, lineNumber: number): NetworkNode => {
    const existing = nodeMap.get(parsed.id);
    if (existing) {
      if (parsed.explicit) {
        if (parsed.label !== undefined) existing.label = parsed.label;
        if (parsed.shape) existing.shape = parsed.shape;
      }
      return existing;
    }
    const created: NetworkNode = {
      id: parsed.id,
      label: parsed.label ?? parsed.id,
      shape: parsed.shape ?? 'circle',
      size: pendingSizes.get(parsed.id) ?? 'md',
      manualPosition: pendingPositions.get(parsed.id),
      style: pendingStyles.get(parsed.id),
      lineNumber,
    };
    nodes.push(created);
    nodeMap.set(created.id, created);
    return created;
  };

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    const lineNumber = i + 1;

    if (!trimmed) continue;

    // Metadata comments: %% @pos id:x,y and %% @size id:sm|md|lg
    const posMatch = trimmed.match(/^%%\s*@pos\s+([A-Za-z0-9_.-]+)\s*:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (posMatch) {
      const id = posMatch[1];
      const pos = { x: Math.round(Number(posMatch[2])), y: Math.round(Number(posMatch[3])) };
      const existing = nodeMap.get(id);
      if (existing) existing.manualPosition = pos;
      else pendingPositions.set(id, pos);
      continue;
    }

    const sizeMatch = trimmed.match(/^%%\s*@size\s+([A-Za-z0-9_.-]+)\s*:\s*(sm|md|lg)$/i);
    if (sizeMatch) {
      const id = sizeMatch[1];
      const sz = sizeMatch[2].toLowerCase() as NetworkNodeSize;
      const existing = nodeMap.get(id);
      if (existing) existing.size = sz;
      else pendingSizes.set(id, sz);
      continue;
    }

    if (trimmed.startsWith('%%')) {
      extraLines.push(trimmed);
      continue;
    }

    const statements = splitStatements(trimmed);
    for (const stmt of statements) {
      const styleMatch = stmt.match(/^style\s+([A-Za-z0-9_.-]+)\s+(.+)$/i);
      if (styleMatch) {
        const id = styleMatch[1];
        const parsedStyle = parseStyleProps(styleMatch[2]);
        const existing = nodeMap.get(id);
        if (existing) {
          existing.style = { ...existing.style, ...parsedStyle };
        } else {
          pendingStyles.set(id, { ...pendingStyles.get(id), ...parsedStyle });
        }
        continue;
      }

      const linkStyleMatch = stmt.match(/^linkStyle\s+(\d+)\s+(.+)$/i);
      if (linkStyleMatch) {
        const idx = Number(linkStyleMatch[1]);
        const props = parseStyleProps(linkStyleMatch[2]);
        if (props.stroke) {
          pendingLinkStyles.set(idx, props.stroke);
        }
        continue;
      }

      // Check for edges (possibly chained: A --- B --- C)
      const firstOp = findNextEdgeOperator(stmt, 0);
      if (firstOp) {
        const groups: string[] = [];
        const ops: EdgeOpMatch[] = [];
        let cursor = 0;
        let op: EdgeOpMatch | null = firstOp;

        while (op) {
          groups.push(stmt.slice(cursor, op.start).trim());
          ops.push(op);
          cursor = op.end;
          op = findNextEdgeOperator(stmt, cursor);
        }
        groups.push(stmt.slice(cursor).trim());

        const parsedGroups = groups.map((g) =>
          splitTopLevelByAmpersand(g)
            .map((tok) => parseNodeExpr(tok))
            .filter((x): x is ParsedNodeExpr => x !== null),
        );

        for (const group of parsedGroups) {
          for (const expr of group) {
            upsertNode(expr, lineNumber);
          }
        }

        for (let gi = 0; gi < ops.length; gi++) {
          const sources = parsedGroups[gi];
          const targets = parsedGroups[gi + 1];
          const curOp = ops[gi];
          for (const s of sources) {
            for (const t of targets) {
              edges.push({
                id: `ne_${++edgeSeq}`,
                source: s.id,
                target: t.id,
                label: curOp.label || undefined,
                edgeStyle: curOp.edgeStyle,
                lineNumber,
              });
            }
          }
        }
        continue;
      }

      // Standalone node declaration
      const single = parseNodeExpr(stmt);
      if (single) {
        upsertNode(single, lineNumber);
        continue;
      }

      extraLines.push(stmt);
    }
  }

  // Apply deferred linkStyle colors
  for (const [idx, stroke] of pendingLinkStyles.entries()) {
    if (edges[idx]) {
      edges[idx].color = stroke;
    }
  }

  return {
    ok: true,
    ast: {
      kind: 'network',
      keyword,
      direction,
      leadingLines,
      nodes,
      edges,
      extraLines,
      warnings,
    },
  };
}
