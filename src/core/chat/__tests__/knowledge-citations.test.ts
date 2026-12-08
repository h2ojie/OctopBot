import type { HistoryMessage } from '../../api/types';
import {
  citationsFromToolResultFrame,
  exchangeCitationsFromHistory,
  mergeCitations,
  parseKnowledgeCitations,
  stripCitationMarkers,
  type KnowledgeCitation,
} from '../knowledge-citations';

function marker(rows: unknown[]): string {
  return `<!--octop-kb-citations:${JSON.stringify(rows)}-->`;
}

const DOC_A = { kb_id: 'kb1', kb_name: 'Handbook', doc_id: 'd1', filename: 'a.md', path: 'x/a.md' };
const DOC_B = { kb_id: 'kb1', kb_name: 'Handbook', doc_id: 'd2', filename: 'b.pdf', path: '' };

const CITE_A: KnowledgeCitation = {
  kbId: 'kb1',
  kbName: 'Handbook',
  docId: 'd1',
  filename: 'a.md',
  path: 'x/a.md',
};
const CITE_B: KnowledgeCitation = {
  kbId: 'kb1',
  kbName: 'Handbook',
  docId: 'd2',
  filename: 'b.pdf',
};

describe('parseKnowledgeCitations', () => {
  it('splits passages from the trailing marker', () => {
    const parsed = parseKnowledgeCitations(`passages\n\n${marker([DOC_A, DOC_B])}`);
    expect(parsed.text).toBe('passages');
    expect(parsed.citations).toEqual([CITE_A, CITE_B]);
  });

  it('leaves output without a marker unchanged', () => {
    expect(parseKnowledgeCitations('plain output')).toEqual({
      text: 'plain output',
      citations: [],
    });
  });

  it('drops a malformed marker without citing anything', () => {
    const parsed = parseKnowledgeCitations('passages\n\n<!--octop-kb-citations:[{oops]-->');
    expect(parsed).toEqual({ text: 'passages', citations: [] });
  });

  it('ignores a marker whose payload is not a list', () => {
    const parsed = parseKnowledgeCitations('x\n<!--octop-kb-citations:[1]-->');
    expect(parsed.citations).toEqual([]);
    expect(parsed.text).toBe('x');
  });

  it('skips rows without a document id and falls back to the id for a name', () => {
    const parsed = parseKnowledgeCitations(
      `x${marker([{ kb_id: 'kb1' }, null, 'row', { doc_id: 'd3' }])}`,
    );
    expect(parsed.citations).toEqual([{ kbId: '', kbName: '', docId: 'd3', filename: 'd3' }]);
  });

  it('lists a document once', () => {
    const parsed = parseKnowledgeCitations(`x${marker([DOC_A, DOC_A, DOC_B])}`);
    expect(parsed.citations.map(c => c.docId)).toEqual(['d1', 'd2']);
  });

  it('reads markers inside text content blocks', () => {
    const parsed = parseKnowledgeCitations([
      { type: 'text', text: `passages\n\n${marker([DOC_A])}` },
    ]);
    expect(parsed.citations).toEqual([CITE_A]);
  });
});

describe('mergeCitations', () => {
  it('returns the base list when nothing is new', () => {
    const base = [CITE_A];
    expect(mergeCitations(base, [CITE_A])).toBe(base);
    expect(mergeCitations(base, [])).toBe(base);
  });

  it('appends new documents in order', () => {
    expect(mergeCitations([CITE_A], [CITE_B, CITE_A])).toEqual([CITE_A, CITE_B]);
  });
});

describe('citationsFromToolResultFrame', () => {
  it('collects citations from every tool message of the frame', () => {
    const frame = {
      type: 'tool_result',
      node: 'tools',
      messages: [
        { type: 'tool', name: 'search_knowledge', content: `p\n\n${marker([DOC_A])}` },
        { type: 'tool', name: 'search_knowledge', content: `q\n\n${marker([DOC_A, DOC_B])}` },
      ],
    };
    expect(citationsFromToolResultFrame(frame)).toEqual([CITE_A, CITE_B]);
  });

  it('returns nothing for ordinary tool output', () => {
    expect(
      citationsFromToolResultFrame({ type: 'tool_result', name: 'shell', id: 'c', output: 'ok' }),
    ).toEqual([]);
  });
});

describe('stripCitationMarkers', () => {
  it('leaves ordinary text alone', () => {
    const text = 'a < b and <b>bold</b>';
    expect(stripCitationMarkers(text)).toBe(text);
  });

  it('removes an echoed marker anywhere in the reply', () => {
    expect(stripCitationMarkers(`Answer.\n\n${marker([DOC_A])}`)).toBe('Answer.');
    expect(stripCitationMarkers(`Intro\n\n${marker([DOC_A])}\n\nMore`)).toBe('Intro\n\nMore');
  });

  it('hides a marker that never closes', () => {
    expect(stripCitationMarkers('Answer.\n\n<!--octop-kb-citations:[{"doc_id":"d1"')).toBe(
      'Answer.',
    );
  });

  it('holds back a possible marker start only while streaming', () => {
    expect(stripCitationMarkers('Answer <!--oct', true)).toBe('Answer ');
    expect(stripCitationMarkers('Answer <!--oct')).toBe('Answer <!--oct');
    expect(stripCitationMarkers('a <b', true)).toBe('a <b');
  });
});

describe('exchangeCitationsFromHistory', () => {
  const search = (id: string, rows: unknown[]): HistoryMessage => ({
    role: 'tool',
    content: [
      { type: 'tool_result', id, name: 'search_knowledge', output: `p\n\n${marker(rows)}` },
    ],
  });

  it('attaches each exchange’s citations to its answer', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'q1' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'c1', name: 'search_knowledge', input: {} },
          { type: 'tool_use', id: 'c2', name: 'search_knowledge', input: {} },
        ],
      },
      search('c1', [DOC_A]),
      search('c2', [DOC_B, DOC_A]),
      { role: 'assistant', content: [{ type: 'text', text: 'answer 1' }] },
      { role: 'user', content: [{ type: 'text', text: 'q2' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'answer 2' }] },
    ];
    const map = exchangeCitationsFromHistory(messages);
    expect(map.get(4)).toEqual([CITE_A, CITE_B]);
    expect(map.has(6)).toBe(false);
  });

  it('does not carry citations across a user message or onto an error', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'q1' }] },
      search('c1', [DOC_A]),
      { role: 'assistant', status: 'error', content: [{ type: 'text', text: 'failed' }] },
      { role: 'user', content: [{ type: 'text', text: 'q2' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'answer' }] },
    ];
    expect(exchangeCitationsFromHistory(messages).size).toBe(0);
  });

  it('skips an answer that is only an echoed marker', () => {
    const messages: HistoryMessage[] = [
      search('c1', [DOC_A]),
      { role: 'assistant', content: [{ type: 'text', text: marker([DOC_A]) }] },
      { role: 'assistant', content: [{ type: 'text', text: 'real answer' }] },
    ];
    const map = exchangeCitationsFromHistory(messages);
    expect([...map.keys()]).toEqual([2]);
  });
});
