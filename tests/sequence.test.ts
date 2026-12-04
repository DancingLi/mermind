import { describe, expect, it } from 'vitest';
import { parseSequence } from '@shared/mermaid/sequenceParser';
import { serializeSequence } from '@shared/mermaid/sequenceSerializer';
import {
  addSequenceMessage,
  addSequenceNote,
  addSequenceParticipant,
  deleteSequenceItem,
  deleteSequenceParticipant,
  moveSequenceItem,
  moveSequenceParticipant,
  toggleSequenceAutonumber,
  updateSequenceItem,
  updateSequenceParticipant,
} from '@shared/mermaid/sequenceOps';

describe('Sequence diagram parser, serializer & AST ops', () => {
  const sample = `sequenceDiagram
  autonumber
  actor User as 用户
  participant API as 网关服务
  participant DB as 数据库

  User->>API: 发起登录请求
  Note right of API: 校验 Token
  API->>DB: 查询用户信息
  DB-->>API: 返回记录
  API-->>User: 登录成功`;

  it('parses participants, actors, autonumber, messages, notes, and preserves raw blocks', () => {
    const parsed = parseSequence(sample);
    expect(parsed.ok).toBe(true);
    const ast = parsed.ast!;
    expect(ast.autonumber).toBe(true);
    expect(ast.participants).toHaveLength(3);
    expect(ast.participants[0]).toMatchObject({ id: 'User', alias: '用户', kind: 'actor' });
    expect(ast.items).toHaveLength(5);
    expect(ast.items[1].type).toBe('note');
    expect(ast.items[0].type === 'message' && ast.items[0].arrow).toBe('->>');

    const withLoop = parseSequence(`sequenceDiagram\n  A->>B: Ping\n  loop Retry\n    B-->>A: Pong\n  end`);
    expect(withLoop.ok).toBe(true);
    expect(withLoop.ast!.participants.map((p) => p.id)).toEqual(['A', 'B']);
    expect(withLoop.ast!.items.some((i) => i.type === 'raw' && i.raw === 'loop Retry')).toBe(true);
  });

  it('supports adding, renaming, reordering, and deleting participants, messages, and notes', () => {
    let ast = parseSequence(sample).ast!;

    ast = toggleSequenceAutonumber(ast);
    expect(ast.autonumber).toBe(false);

    const addedP = addSequenceParticipant(ast, { alias: '缓存服务', kind: 'participant' });
    ast = addedP.ast;
    expect(ast.participants).toHaveLength(4);

    const movedP = moveSequenceParticipant(ast, addedP.newParticipantUid, 'left');
    ast = movedP.ast;
    expect(ast.participants[2].alias).toBe('缓存服务');

    const renamedP = updateSequenceParticipant(ast, movedP.nextParticipantUid, {
      id: 'Redis',
      alias: 'Redis 缓存',
    });
    ast = renamedP.ast;

    const addedMsg = addSequenceMessage(ast, {
      from: 'API',
      to: 'Redis',
      arrow: '-)',
      text: '异步写入缓存',
    });
    ast = addedMsg.ast;

    const addedNote = addSequenceNote(ast, {
      placement: 'over',
      actors: ['API', 'Redis'],
      text: 'TTL 300s',
      afterItemUid: addedMsg.newItemUid,
    });
    ast = addedNote.ast;

    ast = updateSequenceItem(ast, addedMsg.newItemUid, { text: '写入会话缓存' });
    const movedMsg = moveSequenceItem(ast, addedMsg.newItemUid, 'up');
    ast = movedMsg.ast;

    const code = serializeSequence(ast);
    const reparsed = parseSequence(code);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.ast!.participants.map((p) => p.id)).toEqual(['User', 'API', 'Redis', 'DB']);
    expect(
      reparsed.ast!.items.some((it) => it.type === 'message' && it.text === '写入会话缓存'),
    ).toBe(true);

    const delItem = deleteSequenceItem(reparsed.ast!, reparsed.ast!.items[0].uid);
    expect(delItem.ast.items).toHaveLength(reparsed.ast!.items.length - 1);

    const delP = deleteSequenceParticipant(delItem.ast, delItem.ast.participants[2].uid);
    expect(delP.ast.participants).toHaveLength(3);
    expect(
      delP.ast.items.some((it) => it.type === 'message' && (it.from === 'Redis' || it.to === 'Redis')),
    ).toBe(false);
  });
});
