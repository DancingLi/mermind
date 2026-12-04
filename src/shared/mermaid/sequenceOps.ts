import type {
  SequenceArrowType,
  SequenceAST,
  SequenceItem,
  SequenceNotePlacement,
  SequenceParticipant,
  SequenceParticipantKind,
} from '../types';

export function cloneSequenceAST(ast: SequenceAST): SequenceAST {
  return {
    ...ast,
    leadingLines: [...ast.leadingLines],
    participants: ast.participants.map((p) => ({ ...p })),
    items: ast.items.map((it) =>
      it.type === 'note' ? { ...it, actors: [...it.actors] } : { ...it },
    ),
    warnings: ast.warnings.map((w) => ({ ...w })),
  };
}

function reindexSequenceUids(ast: SequenceAST): {
  participantMap: Map<string, string>;
  itemMap: Map<string, string>;
} {
  const participantMap = new Map<string, string>();
  const itemMap = new Map<string, string>();

  ast.participants.forEach((p, idx) => {
    const nextUid = `sp_${idx + 1}`;
    participantMap.set(p.uid, nextUid);
    p.uid = nextUid;
  });

  ast.items.forEach((it, idx) => {
    const nextUid = `si_${idx + 1}`;
    itemMap.set(it.uid, nextUid);
    it.uid = nextUid;
  });

  return { participantMap, itemMap };
}

function generateParticipantId(ast: SequenceAST): string {
  const used = new Set(ast.participants.map((p) => p.id));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const ch of letters) {
    if (!used.has(ch)) return ch;
  }
  let idx = ast.participants.length + 1;
  while (used.has(`P${idx}`)) idx++;
  return `P${idx}`;
}

export function toggleSequenceAutonumber(ast: SequenceAST): SequenceAST {
  const next = cloneSequenceAST(ast);
  next.autonumber = !next.autonumber;
  return next;
}

export function addSequenceParticipant(
  ast: SequenceAST,
  options: { alias: string; kind?: SequenceParticipantKind; id?: string },
): { ast: SequenceAST; newParticipantUid: string } {
  const next = cloneSequenceAST(ast);
  const id = options.id?.trim() || generateParticipantId(next);
  const sentinel = '__sp_new__';
  next.participants.push({
    uid: sentinel,
    id,
    alias: options.alias.trim() || id,
    kind: options.kind ?? 'participant',
    explicit: true,
  });
  const { participantMap } = reindexSequenceUids(next);
  return {
    ast: next,
    newParticipantUid: participantMap.get(sentinel) ?? `sp_${next.participants.length}`,
  };
}

export function updateSequenceParticipant(
  ast: SequenceAST,
  participantUid: string,
  patch: Partial<{ id: string; alias: string; kind: SequenceParticipantKind }>,
): { ast: SequenceAST; nextParticipantUid: string } {
  const next = cloneSequenceAST(ast);
  const p = next.participants.find((x) => x.uid === participantUid);
  if (!p) return { ast, nextParticipantUid: participantUid };

  const oldId = p.id;
  if (patch.id !== undefined) {
    const cleanId = patch.id.replace(/[^A-Za-z0-9_.-]/g, '').trim();
    if (cleanId && cleanId !== oldId && !next.participants.some((x) => x.id === cleanId)) {
      p.id = cleanId;
      for (const it of next.items) {
        if (it.type === 'message') {
          if (it.from === oldId) it.from = cleanId;
          if (it.to === oldId) it.to = cleanId;
        } else if (it.type === 'note') {
          it.actors = it.actors.map((a) => (a === oldId ? cleanId : a));
        }
      }
    }
  }
  if (patch.alias !== undefined) {
    p.alias = patch.alias.trim() || undefined;
    p.explicit = true;
  }
  if (patch.kind !== undefined) {
    p.kind = patch.kind;
    p.explicit = true;
  }

  return { ast: next, nextParticipantUid: p.uid };
}

export function moveSequenceParticipant(
  ast: SequenceAST,
  participantUid: string,
  direction: 'left' | 'right',
): { ast: SequenceAST; nextParticipantUid: string } {
  const next = cloneSequenceAST(ast);
  const idx = next.participants.findIndex((p) => p.uid === participantUid);
  const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
  if (idx === -1 || targetIdx < 0 || targetIdx >= next.participants.length) {
    return { ast, nextParticipantUid: participantUid };
  }
  // Ensure explicit declarations so serializer preserves custom participant ordering
  for (const p of next.participants) {
    p.explicit = true;
  }
  const [item] = next.participants.splice(idx, 1);
  next.participants.splice(targetIdx, 0, item);
  const { participantMap } = reindexSequenceUids(next);
  return {
    ast: next,
    nextParticipantUid: participantMap.get(participantUid) ?? participantUid,
  };
}

export function deleteSequenceParticipant(
  ast: SequenceAST,
  participantUid: string,
): { ast: SequenceAST; nextSelectUid?: string } {
  if (ast.participants.length <= 1) {
    return { ast, nextSelectUid: participantUid };
  }
  const next = cloneSequenceAST(ast);
  const idx = next.participants.findIndex((p) => p.uid === participantUid);
  if (idx === -1) return { ast, nextSelectUid: undefined };

  const removed = next.participants[idx];
  next.participants.splice(idx, 1);

  // Remove messages/notes referencing the deleted participant
  next.items = next.items.filter((it) => {
    if (it.type === 'message') return it.from !== removed.id && it.to !== removed.id;
    if (it.type === 'note') return !it.actors.includes(removed.id);
    return true;
  });

  const neighbor = next.participants[Math.max(0, idx - 1)];
  const rawNext = neighbor?.uid;
  const { participantMap } = reindexSequenceUids(next);
  return {
    ast: next,
    nextSelectUid: rawNext ? participantMap.get(rawNext) : undefined,
  };
}

export function addSequenceMessage(
  ast: SequenceAST,
  options?: {
    from?: string;
    to?: string;
    arrow?: SequenceArrowType;
    text?: string;
    afterItemUid?: string;
  },
): { ast: SequenceAST; newItemUid: string } {
  const next = cloneSequenceAST(ast);

  // Ensure at least two participants exist (or fallback to first)
  if (next.participants.length === 0) {
    next.participants.push(
      { uid: 'sp_1', id: 'A', alias: 'A', kind: 'participant', explicit: true },
      { uid: 'sp_2', id: 'B', alias: 'B', kind: 'participant', explicit: true },
    );
  }

  let defaultFrom = next.participants[0].id;
  let defaultTo = next.participants[Math.min(1, next.participants.length - 1)].id;

  let insertIdx = next.items.length;
  if (options?.afterItemUid) {
    const idx = next.items.findIndex((it) => it.uid === options.afterItemUid);
    if (idx >= 0) {
      insertIdx = idx + 1;
      const ref = next.items[idx];
      if (ref.type === 'message') {
        // Flip direction naturally for a conversational reply
        defaultFrom = ref.to;
        defaultTo = ref.from;
      }
    }
  } else {
    const lastMsg = [...next.items].reverse().find((it) => it.type === 'message');
    if (lastMsg && lastMsg.type === 'message') {
      defaultFrom = lastMsg.to;
      defaultTo = lastMsg.from;
    }
  }

  const sentinel = '__si_new__';
  const newItem: SequenceItem = {
    type: 'message',
    uid: sentinel,
    from: options?.from ?? defaultFrom,
    to: options?.to ?? defaultTo,
    arrow: options?.arrow ?? '->>',
    text: options?.text ?? '新消息',
  };

  next.items.splice(insertIdx, 0, newItem);
  const { itemMap } = reindexSequenceUids(next);
  return {
    ast: next,
    newItemUid: itemMap.get(sentinel) ?? `si_${insertIdx + 1}`,
  };
}

export function addSequenceNote(
  ast: SequenceAST,
  options?: {
    placement?: SequenceNotePlacement;
    actors?: string[];
    text?: string;
    afterItemUid?: string;
  },
): { ast: SequenceAST; newItemUid: string } {
  const next = cloneSequenceAST(ast);
  const firstId = next.participants[0]?.id ?? 'A';
  let insertIdx = next.items.length;
  if (options?.afterItemUid) {
    const idx = next.items.findIndex((it) => it.uid === options.afterItemUid);
    if (idx >= 0) insertIdx = idx + 1;
  }

  const sentinel = '__si_note__';
  const newItem: SequenceItem = {
    type: 'note',
    uid: sentinel,
    placement: options?.placement ?? 'right of',
    actors: options?.actors && options.actors.length > 0 ? options.actors : [firstId],
    text: options?.text ?? '备注说明',
  };

  next.items.splice(insertIdx, 0, newItem);
  const { itemMap } = reindexSequenceUids(next);
  return {
    ast: next,
    newItemUid: itemMap.get(sentinel) ?? `si_${insertIdx + 1}`,
  };
}

export function updateSequenceItem(
  ast: SequenceAST,
  itemUid: string,
  patch: Partial<{
    from: string;
    to: string;
    arrow: SequenceArrowType;
    activate: '+' | '-' | undefined;
    placement: SequenceNotePlacement;
    actors: string[];
    text: string;
  }>,
): SequenceAST {
  const next = cloneSequenceAST(ast);
  const item = next.items.find((it) => it.uid === itemUid);
  if (!item) return ast;

  if (item.type === 'message') {
    if (patch.from !== undefined) item.from = patch.from;
    if (patch.to !== undefined) item.to = patch.to;
    if (patch.arrow !== undefined) item.arrow = patch.arrow;
    if ('activate' in patch) item.activate = patch.activate;
    if (patch.text !== undefined) item.text = patch.text;
  } else if (item.type === 'note') {
    if (patch.placement !== undefined) item.placement = patch.placement;
    if (patch.actors !== undefined && patch.actors.length > 0) item.actors = patch.actors;
    if (patch.text !== undefined) item.text = patch.text;
  }

  return next;
}

export function moveSequenceItem(
  ast: SequenceAST,
  itemUid: string,
  direction: 'up' | 'down',
): { ast: SequenceAST; nextItemUid: string } {
  const next = cloneSequenceAST(ast);
  const idx = next.items.findIndex((it) => it.uid === itemUid);
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || targetIdx < 0 || targetIdx >= next.items.length) {
    return { ast, nextItemUid: itemUid };
  }
  const [item] = next.items.splice(idx, 1);
  next.items.splice(targetIdx, 0, item);
  const { itemMap } = reindexSequenceUids(next);
  return {
    ast: next,
    nextItemUid: itemMap.get(itemUid) ?? itemUid,
  };
}

export function deleteSequenceItem(
  ast: SequenceAST,
  itemUid: string,
): { ast: SequenceAST; nextSelectUid?: string } {
  const next = cloneSequenceAST(ast);
  const idx = next.items.findIndex((it) => it.uid === itemUid);
  if (idx === -1) return { ast, nextSelectUid: undefined };

  next.items.splice(idx, 1);
  const neighbor = next.items[Math.max(0, idx - 1)];
  const rawNext = neighbor?.uid;
  const { itemMap } = reindexSequenceUids(next);
  return {
    ast: next,
    nextSelectUid: rawNext ? itemMap.get(rawNext) : undefined,
  };
}

export function findSequenceParticipant(
  ast: SequenceAST,
  uid?: string,
): SequenceParticipant | undefined {
  if (!uid) return undefined;
  return ast.participants.find((p) => p.uid === uid);
}

export function findSequenceItem(ast: SequenceAST, uid?: string): SequenceItem | undefined {
  if (!uid) return undefined;
  return ast.items.find((it) => it.uid === uid);
}
