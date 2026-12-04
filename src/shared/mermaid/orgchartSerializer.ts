import type { OrgChartAST, OrgChartNode } from '../types';

function escapeQuoted(text: string): string {
  return text.replace(/"/g, '\\"').replace(/\r?\n/g, '<br/>');
}

function formatNodeLabel(node: OrgChartNode): string {
  const name = escapeQuoted(node.name.trim() || node.id);
  const role = node.role?.trim();
  if (role) {
    return `${name}<br/>${escapeQuoted(role)}`;
  }
  return name;
}

export function serializeOrgChart(ast: OrgChartAST): string {
  const lines: string[] = [];

  for (const l of ast.leadingLines) {
    lines.push(l);
  }

  lines.push('%% @orgchart');
  lines.push(`flowchart ${ast.direction || 'TD'}`);

  const nodeLines: string[] = [];
  const edgeLines: string[] = [];
  const styleLines: string[] = [];

  const walk = (node: OrgChartNode) => {
    nodeLines.push(`  ${node.id}["${formatNodeLabel(node)}"]`);

    if (node.style) {
      const props: string[] = [];
      if (node.style.fill) props.push(`fill:${node.style.fill}`);
      if (node.style.stroke) props.push(`stroke:${node.style.stroke}`);
      if (node.style.color) props.push(`color:${node.style.color}`);
      if (node.style.strokeWidth) props.push(`stroke-width:${node.style.strokeWidth}`);
      if (props.length > 0) {
        styleLines.push(`  style ${node.id} ${props.join(',')}`);
      }
    }

    for (const child of node.children) {
      edgeLines.push(`  ${node.id} --> ${child.id}`);
      walk(child);
    }
  };

  walk(ast.root);

  lines.push(...nodeLines);
  if (edgeLines.length > 0) {
    lines.push(...edgeLines);
  }
  if (styleLines.length > 0) {
    lines.push('');
    lines.push(...styleLines);
  }
  if (ast.extraLines.length > 0) {
    lines.push('');
    for (const extra of ast.extraLines) {
      lines.push(`  ${extra}`);
    }
  }

  return lines.join('\n') + '\n';
}
