import type {
  ParseDiagnostic,
  ParseResult,
  SequenceArrowType,
  SequenceAST,
  SequenceItem,
  SequenceNotePlacement,
  SequenceParticipant,
  SequenceParticipantKind,
} from '../types';

const MESSAGE_RE =
  /^([^\s:<>-]+(?:\s+[^\s:<>-]+)*?)\s*(<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\)|-\))([+-])?\s*([^\s:<>-]+(?:\s+[^\s:<>-]+)*?)\s*:\s*(.*)$/;

const NOTE_RE = /^Note\s+(left of|right of|over)\s+([^:]+?)\s*:\s*(.*)$/i;

const PARTICIPANT_RE = /^(participant|actor)\s+(.+)$/i;

export function parseSequence(code: string): ParseResult<SequenceAST> {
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

    if (/^sequenceDiagram\b/i.test(trimmed)) {
      headerIdx = i;
      break;
    }

    return {
      ok: false,
      error: {
        line: i + 1,
        message: 'Expected "sequenceDiagram" declaration header',
        severity: 'error',
      },
    };
  }

  if (headerIdx === -1) {
    return {
      ok: false,
      error: {
        line: 1,
        message: 'Missing "sequenceDiagram" header',
        severity: 'error',
      },
    };
  }

  let autonumber = false;
  const participants: SequenceParticipant[] = [];
  const participantById = new Map<string, SequenceParticipant>();
  const items: SequenceItem[] = [];
  let itemSeq = 0;

  const ensureParticipant = (
    rawId: string,
    opts?: { kind?: SequenceParticipantKind; alias?: string; explicit?: boolean; lineNumber?: number },
  ): SequenceParticipant => {
    const id = rawId.trim();
    const existing = participantById.get(id);
    if (existing) {
      if (opts?.explicit) {
        existing.explicit = true;
        if (opts.kind) existing.kind = opts.kind;
        if (opts.alias !== undefined) existing.alias = opts.alias || undefined;
      }
      return existing;
    }
    const p: SequenceParticipant = {
      uid: `sp_${participants.length + 1}`,
      id,
      alias: opts?.alias || undefined,
      kind: opts?.kind ?? 'participant',
      explicit: Boolean(opts?.explicit),
      lineNumber: opts?.lineNumber,
    };
    participants.push(p);
    participantById.set(id, p);
    return p;
  };

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    const lineNumber = i + 1;

    if (!trimmed) continue;

    if (/^autonumber$/i.test(trimmed)) {
      autonumber = true;
      continue;
    }

    const pMatch = trimmed.match(PARTICIPANT_RE);
    if (pMatch) {
      const kind = pMatch[1].toLowerCase() as SequenceParticipantKind;
      const body = pMatch[2].trim();
      const asMatch = body.match(/^(.+?)\s+as\s+(.+)$/i);
      if (asMatch) {
        ensureParticipant(asMatch[1].trim(), {
          kind,
          alias: asMatch[2].trim(),
          explicit: true,
          lineNumber,
        });
      } else {
        ensureParticipant(body, {
          kind,
          explicit: true,
          lineNumber,
        });
      }
      continue;
    }

    const noteMatch = trimmed.match(NOTE_RE);
    if (noteMatch) {
      const placement = noteMatch[1].toLowerCase() as SequenceNotePlacement;
      const actors = noteMatch[2]
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      for (const a of actors) ensureParticipant(a, { explicit: false, lineNumber });
      items.push({
        type: 'note',
        uid: `si_${++itemSeq}`,
        placement,
        actors,
        text: noteMatch[3].trim(),
        lineNumber,
      });
      continue;
    }

    const msgMatch = trimmed.match(MESSAGE_RE);
    if (msgMatch) {
      const from = msgMatch[1].trim();
      const arrow = msgMatch[2] as SequenceArrowType;
      const activate = (msgMatch[3] as '+' | '-' | undefined) ?? undefined;
      const to = msgMatch[4].trim();
      const text = msgMatch[5].trim();
      ensureParticipant(from, { explicit: false, lineNumber });
      ensureParticipant(to, { explicit: false, lineNumber });
      items.push({
        type: 'message',
        uid: `si_${++itemSeq}`,
        from,
        to,
        arrow,
        activate,
        text,
        lineNumber,
      });
      continue;
    }

    // Preserve comments and advanced blocks (loop/alt/opt/par/rect/end/activate/deactivate)
    items.push({
      type: 'raw',
      uid: `si_${++itemSeq}`,
      raw: trimmed,
      lineNumber,
    });
  }

  return {
    ok: true,
    ast: {
      kind: 'sequence',
      leadingLines,
      autonumber,
      participants,
      items,
      warnings,
    },
  };
}
