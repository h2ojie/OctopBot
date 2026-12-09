import type { HistoryMessage } from '../../api/types';
import { turnsFromHistory } from '../history-turns';

const pdf = {
  type: 'file' as const,
  workspace_path: 'outbound/plan.pdf',
  filename: 'plan.pdf',
  media_type: 'application/pdf',
};

describe('turnsFromHistory', () => {
  it('replays user and assistant text as before', () => {
    const turns = turnsFromHistory('main', [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'hello' }] },
    ]);
    expect(turns).toEqual([
      { kind: 'user', id: 'hist:@2', text: 'hi', attachments: undefined },
      {
        kind: 'assistant',
        id: 'hist:@1',
        text: 'hello',
        process: undefined,
        citations: undefined,
        intermediate: false,
        messageId: undefined,
      },
    ]);
  });

  it('puts a delivered file under the answer that follows the tool', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'make a plan' }] },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', name: 'send_file', id: 'c1', input: {} }],
      },
      {
        role: 'tool',
        content: [{ type: 'tool_result', id: 'c1', name: 'send_file', output: 'ok' }, pdf],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }] },
    ];
    const turns = turnsFromHistory('main', messages);
    expect(turns).toHaveLength(2);
    const answer = turns[1];
    expect(answer.kind).toBe('assistant');
    if (answer.kind !== 'assistant') {
      return;
    }
    expect(answer.text).toBe('Here it is.');
    expect(answer.files?.map(f => f.name)).toEqual(['plan.pdf']);
    expect(answer.process?.tools).toBe(1);
  });

  it('keeps files the assistant row itself carries', () => {
    const turns = turnsFromHistory('main', [
      { role: 'user', content: [{ type: 'text', text: 'q' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'done' }, pdf] },
    ]);
    const answer = turns[1];
    expect(answer.kind === 'assistant' && answer.files?.length).toBe(1);
  });

  it('adds a file-only answer when the exchange ends without text', () => {
    const turns = turnsFromHistory('main', [
      { role: 'user', content: [{ type: 'text', text: 'q' }] },
      { role: 'tool', content: [pdf] },
      { role: 'user', content: [{ type: 'text', text: 'next' }] },
    ]);
    expect(turns.map(t => t.kind)).toEqual(['user', 'assistant', 'user']);
    const answer = turns[1];
    expect(answer.kind === 'assistant' && answer.text).toBe('');
    expect(answer.kind === 'assistant' && answer.files?.[0].name).toBe('plan.pdf');
  });

  it('attaches files that arrive after the answer to that answer, once', () => {
    const turns = turnsFromHistory('main', [
      { role: 'user', content: [{ type: 'text', text: 'q' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'sending' }] },
      { role: 'tool', content: [pdf] },
      { role: 'tool', content: [pdf] },
    ]);
    expect(turns).toHaveLength(2);
    const answer = turns[1];
    expect(answer.kind === 'assistant' && answer.files?.length).toBe(1);
  });

  it("links a team member's file to that member's workspace", () => {
    const turns = turnsFromHistory('room', [
      { role: 'user', content: [{ type: 'text', text: 'q' }] },
      { role: 'tool', agent_id: 'member-1', content: [pdf] },
      {
        role: 'assistant',
        agent_id: 'member-2',
        content: [
          { type: 'text', text: 'a' },
          { ...pdf, workspace_path: 'outbound/notes.pdf' },
        ],
      },
      { role: 'tool', content: [{ ...pdf, workspace_path: 'outbound/room.pdf' }] },
    ]);
    const answer = turns[1];
    if (answer.kind !== 'assistant') {
      throw new Error('expected an answer');
    }
    expect(answer.files?.map(f => f.url)).toEqual([
      '/api/agents/member-1/workspace/download?path=outbound%2Fplan.pdf',
      '/api/agents/member-2/workspace/download?path=outbound%2Fnotes.pdf',
      '/api/agents/room/workspace/download?path=outbound%2Froom.pdf',
    ]);
  });

  it('maps user uploads through inbound_attachments, not file cards', () => {
    const turns = turnsFromHistory('main', [
      {
        role: 'user',
        content: [],
        inbound_attachments: [
          {
            filename: 'pic.png',
            media_type: 'image/png',
            kind: 'image',
            workspace_path: 'inbound/pic.png',
          },
        ],
      },
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0].kind === 'user' && turns[0].attachments?.[0].workspace_path).toBe(
      'inbound/pic.png',
    );
  });
});
