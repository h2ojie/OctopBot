import {
  allSettled,
  answerText,
  canAdvance,
  formatQuestionAnswers,
  initialQuestionFlow,
  isLastQuestion,
  reduceQuestionFlow,
  QUESTION_ANSWER_MAX,
  type QuestionFlowAction,
  type QuestionFlowState,
} from '../question-flow';
import type { HitlCardQuestion } from '../turn-reducer';

const db: HitlCardQuestion = {
  question: 'Which database?',
  header: 'Database',
  options: [{ label: 'Postgres' }, { label: 'SQLite' }],
  multiSelect: false,
};
const langs: HitlCardQuestion = {
  question: 'Which languages?',
  options: [{ label: 'Go' }, { label: 'Rust' }, { label: 'Python' }],
  multiSelect: true,
};
const name: HitlCardQuestion = { question: 'Project name?', multiSelect: false };
const questions = [db, langs, name];

function run(actions: QuestionFlowAction[], qs = questions): QuestionFlowState {
  return actions.reduce(
    (state, action) => reduceQuestionFlow(qs, state, action),
    initialQuestionFlow(qs.length),
  );
}

describe('reduceQuestionFlow', () => {
  it('starts on the first question with nothing answered', () => {
    const state = initialQuestionFlow(3);
    expect(state.current).toBe(0);
    expect(state.answers).toHaveLength(3);
    expect(state.collapsed).toBe(false);
    expect(canAdvance(state, questions)).toBe(false);
  });

  it('moves on by itself after a single choice', () => {
    const state = run([{ type: 'pick', label: 'SQLite' }]);
    expect(state.current).toBe(1);
    expect(state.answers[0]).toEqual({ picked: ['SQLite'], other: '', skipped: false });
  });

  it('takes a single choice back when it is tapped again, without moving', () => {
    const qs = [db];
    let state = run([{ type: 'pick', label: 'SQLite' }], qs);
    expect(state.current).toBe(0);
    state = reduceQuestionFlow(qs, state, { type: 'pick', label: 'SQLite' });
    expect(state.answers[0]?.picked).toEqual([]);
  });

  it('toggles several choices and waits for Next', () => {
    const state = run([
      { type: 'goTo', index: 1 },
      { type: 'pick', label: 'Rust' },
      { type: 'pick', label: 'Go' },
      { type: 'pick', label: 'Rust' },
    ]);
    expect(state.current).toBe(1);
    expect(state.answers[1]?.picked).toEqual(['Go']);
    expect(canAdvance(state, questions)).toBe(true);
    expect(reduceQuestionFlow(questions, state, { type: 'next' }).current).toBe(2);
  });

  it('does not advance past an unanswered question or the last one', () => {
    let state = initialQuestionFlow(3);
    expect(reduceQuestionFlow(questions, state, { type: 'next' })).toBe(state);
    state = run([
      { type: 'goTo', index: 2 },
      { type: 'other', text: 'octo' },
    ]);
    expect(isLastQuestion(state, questions)).toBe(true);
    expect(reduceQuestionFlow(questions, state, { type: 'next' })).toBe(state);
  });

  it('lets typed text replace a single choice and add to several', () => {
    let state = run([
      { type: 'pick', label: 'Postgres' },
      { type: 'back' },
      { type: 'other', text: 'DuckDB' },
    ]);
    expect(state.answers[0]).toEqual({ picked: [], other: 'DuckDB', skipped: false });
    state = run([
      { type: 'goTo', index: 1 },
      { type: 'pick', label: 'Go' },
      { type: 'other', text: 'Zig' },
    ]);
    expect(state.answers[1]).toEqual({ picked: ['Go'], other: 'Zig', skipped: false });
  });

  it('clips typed text to what the server accepts', () => {
    const state = run([
      { type: 'goTo', index: 2 },
      { type: 'other', text: 'x'.repeat(9000) },
    ]);
    expect(state.answers[2]?.other).toHaveLength(QUESTION_ANSWER_MAX);
  });

  it('skips a question, clears its answer and moves on', () => {
    const state = run([{ type: 'other', text: 'maybe' }, { type: 'skip' }]);
    expect(state.answers[0]).toEqual({ picked: [], other: '', skipped: true });
    expect(state.current).toBe(1);
  });

  it('un-skips a question once it is answered', () => {
    const state = run([{ type: 'skip' }, { type: 'back' }, { type: 'pick', label: 'SQLite' }]);
    expect(state.answers[0]).toEqual({ picked: ['SQLite'], other: '', skipped: false });
  });

  it('steps back, jumps by index within range, and toggles collapse', () => {
    let state = run([{ type: 'goTo', index: 9 }]);
    expect(state.current).toBe(2);
    state = reduceQuestionFlow(questions, state, { type: 'back' });
    expect(state.current).toBe(1);
    state = run([{ type: 'back' }]);
    expect(state.current).toBe(0);
    state = reduceQuestionFlow(questions, state, { type: 'toggleCollapsed' });
    expect(state.collapsed).toBe(true);
    expect(state.current).toBe(0);
  });

  it('settles the card once every question is answered or skipped', () => {
    const state = run([
      { type: 'pick', label: 'Postgres' },
      { type: 'skip' },
      { type: 'other', text: 'octo' },
    ]);
    expect(allSettled(state, questions)).toBe(true);
    expect(allSettled(initialQuestionFlow(0), [])).toBe(false);
  });
});

describe('answerText', () => {
  it('keeps option order and puts typed text last', () => {
    expect(answerText(langs, { picked: ['Python', 'Go'], other: ' Zig ', skipped: false })).toBe(
      'Go; Python; Zig',
    );
    expect(answerText(name, { picked: [], other: '  ', skipped: false })).toBeNull();
  });
});

describe('formatQuestionAnswers', () => {
  it('sends a single question as its bare answer', () => {
    expect(
      formatQuestionAnswers([db], [{ picked: ['SQLite'], other: '', skipped: false }], 'Skipped'),
    ).toBe('SQLite');
  });

  it('sends several as one line each, with the skipped text for skipped ones', () => {
    const state = run([
      { type: 'pick', label: 'Postgres' },
      { type: 'skip' },
      { type: 'other', text: 'octo' },
    ]);
    expect(formatQuestionAnswers(questions, state.answers, 'You choose')).toBe(
      'Database: Postgres\nWhich languages?: You choose\nProject name?: octo',
    );
  });

  it('returns null while a question is still open', () => {
    const state = run([{ type: 'pick', label: 'Postgres' }]);
    expect(formatQuestionAnswers(questions, state.answers, 'Skipped')).toBeNull();
    expect(formatQuestionAnswers([], [], 'Skipped')).toBeNull();
  });
});
