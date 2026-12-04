import type {
  NodeVisualStyle,
  OrgChartAST,
  OrgChartDirection,
  OrgChartNode,
  ParseDiagnostic,
  ParseResult,
} from '../types';

function unquote(raw: string): string {
  const t = raw.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1).replace(/\\"/g, '"');
  }
  return t;
}

function splitNameAndRole(rawLabel: string): { name: string; role?: string } {
  const normalized = rawLabel.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n');
  const lines = normalized
    .split('\n')
    .map((s) => s.trim())
    .filter((s, idx) => idx === 0 || s.length > 0);
  const name = lines[0] ?? '';
  const role = lines.slice(1).join(' · ').trim() || undefined;
  return { name, role };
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

interface ParsedNodeToken {
  id: string;
  name?: string;
  role?: string;
}

function parseNodeToken(rawToken: string): ParsedNodeToken | null {
  const token = rawToken.trim();
  if (!token) return null;

  const idMatch = token.match(/^([A-Za-z0-9_.-]+)([\s\S]*)$/);
  if (!idMatch) return null;
  const id = idMatch[1];
  const rest = idMatch[2].trim();
  if (!rest) return { id };

  const patterns = [
    /^\(\[([\s\S]*)\]\)$/,
    /^\(\(([\s\S]*)\)\)$/,
    /^\[\[([\s\S]*)\]\]$/,
    /^\{\{([\s\S]*)\}\}$/,
    /^\[([\s\S]*)\]$/,
    /^\(([\s\S]*)\)$/,
    /^\{([\s\S]*)\}$/,
  ];

  for (const re of patterns) {
    const m = rest.match(re);
    if (m) {
      const label = unquote(m[1]);
      const { name, role } = splitNameAndRole(label);
      return { id, name: name || id, role };
    }
  }

  return { id };
}

export function parseOrgChart(code: string): ParseResult<OrgChartAST> {
  const rawLines = code.replace(/\r\n/g, '\n').split('\n');
  const leadingLines: string[] = [];
  const warnings: ParseDiagnostic[] = [];

  let headerIdx = -1;
  let direction: OrgChartDirection = 'TD';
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
    if (/^%%\s*@orgchart\b/i.test(trimmed)) {
      // Handled implicitly by OrgChart serializer
      continue;
    }
    if (!trimmed || trimmed.startsWith('%%')) {
      leadingLines.push(line);
      continue;
    }

    const headerMatch = trimmed.match(/^(?:flowchart|graph)(?:\s+(TD|TB|LR))?\b/i);
    if (headerMatch) {
      const dir = (headerMatch[1] ?? 'TD').toUpperCase();
      direction = dir === 'LR' ? 'LR' : 'TD';
      headerIdx = i;
      break;
    }

    return {
      ok: false,
      error: {
        line: i + 1,
        message: 'Expected "flowchart TD" or "flowchart LR" declaration for org chart',
        severity: 'error',
      },
    };
  }

  if (headerIdx === -1) {
    return {
      ok: false,
      error: {
        line: 1,
        message: 'Missing flowchart header in org chart',
        severity: 'error',
      },
    };
  }

  interface FlatNode {
    id: string;
    name: string;
    role?: string;
    style?: NodeVisualStyle;
    lineNumber?: number;
  }

  const nodeOrder: string[] = [];
  const nodeMap = new Map<string, FlatNode>();
  const edges: Array<{ parent: string; child: string }> = [];
  const extraLines: string[] = [];

  const upsertNode = (tok: ParsedNodeToken, lineNumber: number): void => {
    const existing = nodeMap.get(tok.id);
    if (existing) {
      if (tok.name !== undefined) existing.name = tok.name;
      if (tok.role !== undefined) existing.role = tok.role;
      return;
    }
    nodeOrder.push(tok.id);
    nodeMap.set(tok.id, {
      id: tok.id,
      name: tok.name ?? tok.id,
      role: tok.role,
      lineNumber,
    });
  };

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    const lineNumber = i + 1;
    if (!trimmed) continue;

    if (trimmed.startsWith('%%')) {
      extraLines.push(trimmed);
      continue;
    }

    const styleMatch = trimmed.match(/^style\s+([A-Za-z0-9_.-]+)\s+(.+)$/i);
    if (styleMatch) {
      const id = styleMatch[1];
      const parsedStyle = parseStyleProps(styleMatch[2]);
      const existing = nodeMap.get(id);
      if (existing) {
        existing.style = { ...existing.style, ...parsedStyle };
      } else {
        nodeOrder.push(id);
        nodeMap.set(id, { id, name: id, style: parsedStyle, lineNumber });
      }
      continue;
    }

    // Match parent --> child or parent --- child (with optional inline labels)
    const edgeMatch = trimmed.match(/^(.+?)\s*(?:-->|---|==>|\.->)\s*(?:\|[^|]*\|\s*)?(.+)$/);
    if (edgeMatch) {
      const left = parseNodeToken(edgeMatch[1]);
      const right = parseNodeToken(edgeMatch[2]);
      if (left && right) {
        upsertNode(left, lineNumber);
        upsertNode(right, lineNumber);
        edges.push({ parent: left.id, child: right.id });
        continue;
      }
    }

    // Standalone node declaration
    const single = parseNodeToken(trimmed);
    if (single && trimmed !== single.id) {
      upsertNode(single, lineNumber);
      continue;
    }

    extraLines.push(trimmed);
  }

  if (nodeOrder.length === 0) {
    return {
      ok: false,
      error: {
        line: headerIdx + 1,
        message: 'Org chart must contain at least one node',
        severity: 'error',
      },
    };
  }

  // Build tree structure from edges
  const childrenMap = new Map<string, string[]>();
  const parentOf = new Map<string, string>();

  for (const { parent, child } of edges) {
    if (parent === child) continue;
    // Only take first parent per child to maintain a clean tree
    if (parentOf.has(child)) continue;
    // Prevent cycle
    let cur: string | undefined = parent;
    let createsCycle = false;
    while (cur) {
      if (cur === child) {
        createsCycle = true;
        break;
      }
      cur = parentOf.get(cur);
    }
    if (createsCycle) continue;

    parentOf.set(child, parent);
    const list = childrenMap.get(parent) ?? [];
    list.push(child);
    childrenMap.set(parent, list);
  }

  const rootId = nodeOrder.find((id) => !parentOf.has(id)) ?? nodeOrder[0];

  // Attach any extra disconnected root-level nodes under rootId so nothing disappears
  for (const id of nodeOrder) {
    if (id !== rootId && !parentOf.has(id)) {
      parentOf.set(id, rootId);
      const list = childrenMap.get(rootId) ?? [];
      list.push(id);
      childrenMap.set(rootId, list);
    }
  }

  const visited = new Set<string>();
  const buildNode = (id: string): OrgChartNode => {
    visited.add(id);
    const flat = nodeMap.get(id)!;
    const childIds = childrenMap.get(id) ?? [];
    const children: OrgChartNode[] = [];
    for (const cid of childIds) {
      if (!visited.has(cid) && nodeMap.has(cid)) {
        children.push(buildNode(cid));
      }
    }
    return {
      id: flat.id,
      name: flat.name,
      role: flat.role,
      style: flat.style,
      children,
      lineNumber: flat.lineNumber,
    };
  };

  const root = buildNode(rootId);

  return {
    ok: true,
    ast: {
      kind: 'orgchart',
      direction,
      leadingLines,
      root,
      extraLines,
      warnings,
    },
  };
}
