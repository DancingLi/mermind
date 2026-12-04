import type { SequenceAST } from '../types';

export function serializeSequence(ast: SequenceAST): string {
  const lines: string[] = [];

  for (const l of ast.leadingLines) {
    lines.push(l);
  }

  lines.push('sequenceDiagram');

  if (ast.autonumber) {
    lines.push('  autonumber');
  }

  for (const p of ast.participants) {
    if (!p.explicit && !p.alias && p.kind === 'participant') {
      // Keep explicit declarations for any participant that has explicit=true, alias, or actor kind;
      // also emit explicit line if there are no messages referencing it yet so it isn't lost.
      const isReferenced = ast.items.some(
        (it) =>
          (it.type === 'message' && (it.from === p.id || it.to === p.id)) ||
          (it.type === 'note' && it.actors.includes(p.id)),
      );
      if (isReferenced) continue;
    }
    const cleanAlias = p.alias?.trim();
    if (cleanAlias && cleanAlias !== p.id) {
      lines.push(`  ${p.kind} ${p.id} as ${cleanAlias}`);
    } else {
      lines.push(`  ${p.kind} ${p.id}`);
    }
  }

  if (ast.participants.length > 0 && ast.items.length > 0) {
    lines.push('');
  }

  for (const item of ast.items) {
    if (item.type === 'message') {
      const act = item.activate ?? '';
      lines.push(`  ${item.from}${item.arrow}${act}${item.to}: ${item.text}`);
    } else if (item.type === 'note') {
      const actorStr = item.actors.join(',');
      lines.push(`  Note ${item.placement} ${actorStr}: ${item.text}`);
    } else {
      lines.push(`  ${item.raw}`);
    }
  }

  return lines.join('\n') + '\n';
}
