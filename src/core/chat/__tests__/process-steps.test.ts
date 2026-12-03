import type { HistoryMessage } from '../../api/types';
import {
  appendReasoning,
  appendToolCall,
  exchangeProcessesFromHistory,
  reasoningText,
  stepIsVisible,
  stepsFromHistory,
} from '../process-steps';

describe('appendReasoning', () => {
  it('opens a thinking step and grows it with each delta', () => {
    let steps = appendReasoning([], '先看');
    steps = appendReasoning(steps, '一下容器');
    expect(steps).toEqual([{ kind: 'thinking', text: '先看一下容器' }]);
  });

  it('starts a new step after a tool call', () => {
    let steps = appendToolCall([], { index: 0, name: 'shell' });
    steps = appendReasoning(steps, '结果发现了问题');
    expect(steps.map(s => s.kind)).toEqual(['tool', 'thinking']);
  });

  it('ignores empty deltas', () => {
    const steps = appendReasoning([], 'x');
    expect(appendReasoning(steps, '')).toBe(steps);
  });
});

describe('appendToolCall', () => {
  it('folds chunks of one call into a single step', () => {
    let steps = appendToolCall([], { index: 0, name: 'shell' });
    steps = appendToolCall(steps, { index: 0, name: 'shell' });
    expect(steps).toHaveLength(1);
  });

  it('prefers the display name, including when it arrives later', () => {
    let steps = appendToolCall([], { index: 2, name: 'browser_open' });
    steps = appendToolCall(steps, { index: 2, name: 'browser_open', displayName: '打开浏览器' });
    expect(steps).toEqual([{ kind: 'tool', name: '打开浏览器', index: 2 }]);
  });

  it('keeps separate steps for separate indexes', () => {
    let steps = appendToolCall([], { index: 0, name: 'a' });
    steps = appendToolCall(steps, { index: 1, name: 'b' });
    expect(steps).toHaveLength(2);
  });

  it('ignores empty-name chunks and preserves existing tool names', () => {
    expect(appendToolCall([], { index: 0, name: '  ' })).toEqual([]);
    const initial = appendToolCall([], { index: 0, name: 'read_file' });
    expect(appendToolCall(initial, { index: 0, name: '' })).toBe(initial);
  });

  it('updates interleaved parallel tool calls by index without duplicating', () => {
    let steps = appendToolCall([], { index: 0, name: 'read_file' });
    steps = appendToolCall(steps, { index: 1, name: 'grep_search' });
    steps = appendToolCall(steps, { index: 0, name: 'read_file', displayName: '读取文件' });
    expect(steps).toEqual([
      { kind: 'tool', name: '读取文件', index: 0 },
      { kind: 'tool', name: 'grep_search', index: 1 },
    ]);
  });
});

describe('stepsFromHistory', () => {
  const assistant = (content: HistoryMessage['content']): HistoryMessage => ({
    role: 'assistant',
    content,
  });

  it('reads thinking and tool blocks from the latest assistant message', () => {
    const steps = stepsFromHistory([
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      assistant([
        { type: 'thinking', thinking: '先查状态' },
        { type: 'tool_use', name: 'shell', id: 't1', input: {} },
        { type: 'text', text: '好了' },
      ]),
    ]);
    expect(steps).toEqual([
      { kind: 'thinking', text: '先查状态' },
      { kind: 'tool', name: 'shell', index: 0 },
    ]);
  });

  it('returns nothing when the last answer carries no trace', () => {
    expect(stepsFromHistory([assistant([{ type: 'text', text: 'plain' }])])).toEqual([]);
  });

  it('returns nothing without an assistant message', () => {
    expect(stepsFromHistory([{ role: 'user', content: [] }])).toEqual([]);
  });
});

describe('reasoningText', () => {
  it('drops the newlines a burst trails behind it', () => {
    expect(reasoningText('先看容器状态。\n\n')).toBe('先看容器状态。');
  });

  it('keeps the blank line between paragraphs', () => {
    expect(reasoningText('\n第一段\n\n第二段\n')).toBe('第一段\n\n第二段');
  });

  it('folds runs of blank lines', () => {
    expect(reasoningText('第一段\n\n\n\n第二段')).toBe('第一段\n\n第二段');
  });

  it('collapses whitespace-only text to nothing', () => {
    expect(reasoningText('\n\n  ')).toBe('');
  });
});

describe('stepIsVisible', () => {
  it('skips a thinking step with no words', () => {
    expect(stepIsVisible({ kind: 'thinking', text: '\n \n' })).toBe(false);
  });

  it('keeps a thinking step with words', () => {
    expect(stepIsVisible({ kind: 'thinking', text: '先读取 skill' })).toBe(true);
  });

  it('keeps and drops tool calls by name', () => {
    expect(stepIsVisible({ kind: 'tool', name: '读取文件', index: 0 })).toBe(true);
    expect(stepIsVisible({ kind: 'tool', name: '  ', index: 0 })).toBe(false);
  });
});

describe('exchangeProcessesFromHistory', () => {
  it('attaches accumulated thinking and tools per exchange onto the visible reply index', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'q1' }] },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'inspect files' },
          { type: 'tool_use', name: 'read_file', id: 't1', input: {} },
        ],
      },
      {
        role: 'tool',
        content: [{ type: 'tool_result', id: 't1', name: 'read_file', output: 'ok' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'answer 1' }],
      },
      { role: 'user', content: [{ type: 'text', text: 'q2' }] },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'answer 2' }],
      },
    ];
    const map = exchangeProcessesFromHistory(messages);
    expect(map.get(3)).toEqual({
      tools: 1,
      thinking: 1,
      steps: [
        { kind: 'thinking', text: 'inspect files' },
        { kind: 'tool', name: 'read_file', index: 0 },
      ],
    });
    expect(map.get(5)).toBeUndefined();
  });
});
