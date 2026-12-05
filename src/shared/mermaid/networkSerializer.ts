import type { NetworkAST, NetworkEdge, NetworkNode, NodeVisualStyle } from '../types';

function needsQuotes(text: string): boolean {
  return /["[\](){}|&;<>]/.test(text) || text.includes('--') || text.includes('==');
}

function formatLabel(label: string): string {
  const clean = label.replace(/\r?\n/g, ' ').trim();
  if (!clean) return '""';
  if (needsQuotes(clean)) {
    return `"${clean.replace(/"/g, '\\"')}"`;
  }
  return clean;
}

function formatNodeDecl(node: NetworkNode): string {
  const lbl = formatLabel(node.label);
  switch (node.shape) {
    case 'oval':
      return `${node.id}([${lbl}])`;
    case 'rounded':
      return `${node.id}(${lbl})`;
    case 'rect':
      return `${node.id}[${lbl}]`;
    case 'circle':
    default:
      return `${node.id}((${lbl}))`;
  }
}

function formatEdgeOp(edge: NetworkEdge): string {
  const baseOp: Record<NetworkEdge['edgeStyle'], string> = {
    line: '---',
    'dotted-line': '-.-',
    'thick-line': '===',
    arrow: '-->',
    'dotted-arrow': '-.->',
    'thick-arrow': '==>',
    'bi-arrow': '<-->',
  };
  const op = baseOp[edge.edgeStyle] ?? '---';
  if (edge.label && edge.label.trim()) {
    const clean = edge.label.replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim();
    return `${op}|${clean}|`;
  }
  return op;
}

function formatStyle(style?: NodeVisualStyle): string | null {
  if (!style) return null;
  const parts: string[] = [];
  if (style.fill) parts.push(`fill:${style.fill}`);
  if (style.stroke) parts.push(`stroke:${style.stroke}`);
  if (style.color) parts.push(`color:${style.color}`);
  if (style.strokeWidth) parts.push(`stroke-width:${style.strokeWidth}`);
  return parts.length > 0 ? parts.join(',') : null;
}

/**
 * Serialize a NetworkAST into 100% standard Mermaid graph/flowchart syntax
 * with lightweight `%% @network`, `%% @size`, and `%% @pos` metadata comments.
 */
export function serializeNetwork(ast: NetworkAST): string {
  const lines: string[] = [];

  for (const l of ast.leadingLines) {
    lines.push(l);
  }

  lines.push('%% @network');
  lines.push(`${ast.keyword || 'graph'} ${ast.direction || 'TD'}`);

  for (const node of ast.nodes) {
    lines.push(`  ${formatNodeDecl(node)}`);
  }

  for (const edge of ast.edges) {
    lines.push(`  ${edge.source} ${formatEdgeOp(edge)} ${edge.target}`);
  }

  const styleLines: string[] = [];
  for (const node of ast.nodes) {
    const css = formatStyle(node.style);
    if (css) {
      styleLines.push(`  style ${node.id} ${css}`);
    }
  }
  ast.edges.forEach((edge, idx) => {
    if (edge.color) {
      styleLines.push(`  linkStyle ${idx} stroke:${edge.color}`);
    }
  });

  if (styleLines.length > 0) {
    lines.push('');
    lines.push(...styleLines);
  }

  const metaLines: string[] = [];
  for (const node of ast.nodes) {
    if (node.size && node.size !== 'md') {
      metaLines.push(`  %% @size ${node.id}:${node.size}`);
    }
  }
  for (const node of ast.nodes) {
    if (node.manualPosition) {
      metaLines.push(
        `  %% @pos ${node.id}:${Math.round(node.manualPosition.x)},${Math.round(node.manualPosition.y)}`,
      );
    }
  }

  if (metaLines.length > 0) {
    lines.push(...metaLines);
  }

  if (ast.extraLines.length > 0) {
    lines.push('');
    for (const extra of ast.extraLines) {
      lines.push(`  ${extra}`);
    }
  }

  return lines.join('\n') + '\n';
}
