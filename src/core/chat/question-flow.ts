/**
 * The `ask_user_question` card as a stepper: one question at a time, with
 * Back / Next, Skip for a single question, and a collapsed state that keeps
 * the card out of the way while the user reads the chat behind it.
 *
 * Pure state; the card owns rendering and sending. Answers are formatted the
 * way the dashboard sends them, so the agent sees the same reply from either
 * client.
 */

import type { HitlCardQuestion } from './turn-reducer';

/** The server rejects a resume message longer than this. */
export const QUESTION_ANSWER_MAX = 8000;

/** What the user did with one question. */
export interface QuestionAnswer {
  /** Chosen option labels, in the order they were picked. */
  picked: string[];
  /** "Something else" text, or the answer to an open question. */
  other: string;
  /** Passed over with Skip; the agent decides this one. */
  skipped: boolean;
}

export interface QuestionFlowState {
  /** Index of the question on screen. */
  current: number;
  answers: QuestionAnswer[];
  /** Only the title row and the current question's first line show. */
  collapsed: boolean;
}

export type QuestionFlowAction =
  | { type: 'pick'; label: string }
  | { type: 'other'; text: string }
  | { type: 'skip' }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'goTo'; index: number }
  | { type: 'toggleCollapsed' };

const EMPTY_ANSWER: QuestionAnswer = { picked: [], other: '', skipped: false };

export function initialQuestionFlow(count: number): QuestionFlowState {
  return {
    current: 0,
    answers: Array.from({ length: Math.max(0, count) }, () => EMPTY_ANSWER),
    collapsed: false,
  };
}

function answerAt(state: QuestionFlowState, index: number): QuestionAnswer {
  return state.answers[index] ?? EMPTY_ANSWER;
}

/**
 * One question's answer as text, or `null` while it has none. Picked options
 * keep the order the question lists them in; typed text comes last.
 */
export function answerText(question: HitlCardQuestion, answer: QuestionAnswer): string | null {
  const labels = (question.options ?? [])
    .map(option => option.label)
    .filter(label => answer.picked.includes(label));
  const other = answer.other.trim();
  if (other) {
    labels.push(other);
  }
  return labels.length > 0 ? labels.join('; ') : null;
}

/** Answered or skipped — either way the user is done with it. */
export function isSettled(question: HitlCardQuestion, answer: QuestionAnswer): boolean {
  return answer.skipped || answerText(question, answer) !== null;
}

export function isLastQuestion(state: QuestionFlowState, questions: HitlCardQuestion[]): boolean {
  return state.current >= questions.length - 1;
}

/** Next is offered once the question on screen is answered or skipped. */
export function canAdvance(state: QuestionFlowState, questions: HitlCardQuestion[]): boolean {
  const question = questions[state.current] as HitlCardQuestion | undefined;
  return question !== undefined && isSettled(question, answerAt(state, state.current));
}

export function allSettled(state: QuestionFlowState, questions: HitlCardQuestion[]): boolean {
  return questions.length > 0 && questions.every((q, i) => isSettled(q, answerAt(state, i)));
}

function withAnswer(
  state: QuestionFlowState,
  index: number,
  answer: QuestionAnswer,
): QuestionFlowState {
  const answers = state.answers.slice();
  answers[index] = answer;
  return { ...state, answers };
}

function clampIndex(index: number, questions: HitlCardQuestion[]): number {
  return Math.min(Math.max(0, index), Math.max(0, questions.length - 1));
}

export function reduceQuestionFlow(
  questions: HitlCardQuestion[],
  state: QuestionFlowState,
  action: QuestionFlowAction,
): QuestionFlowState {
  const question = questions[state.current] as HitlCardQuestion | undefined;
  switch (action.type) {
    case 'pick': {
      if (!question) {
        return state;
      }
      const answer = answerAt(state, state.current);
      if (question.multiSelect) {
        const picked = answer.picked.includes(action.label)
          ? answer.picked.filter(label => label !== action.label)
          : [...answer.picked, action.label];
        return withAnswer(state, state.current, { ...answer, picked, skipped: false });
      }
      // One choice is the whole answer: tapping it again takes it back, and a
      // new choice replaces typed text and moves on by itself.
      const picking = !(answer.picked.length === 1 && answer.picked[0] === action.label);
      const next = withAnswer(state, state.current, {
        picked: picking ? [action.label] : [],
        other: '',
        skipped: false,
      });
      if (picking && !isLastQuestion(state, questions)) {
        return { ...next, current: state.current + 1 };
      }
      return next;
    }
    case 'other': {
      if (!question) {
        return state;
      }
      const answer = answerAt(state, state.current);
      const other = action.text.slice(0, QUESTION_ANSWER_MAX);
      // A typed answer replaces a single choice; with several it adds one.
      const picked = other.trim() && !question.multiSelect ? [] : answer.picked;
      return withAnswer(state, state.current, { picked, other, skipped: false });
    }
    case 'skip': {
      if (!question) {
        return state;
      }
      const next = withAnswer(state, state.current, { picked: [], other: '', skipped: true });
      return isLastQuestion(state, questions) ? next : { ...next, current: state.current + 1 };
    }
    case 'next':
      if (!canAdvance(state, questions) || isLastQuestion(state, questions)) {
        return state;
      }
      return { ...state, current: state.current + 1 };
    case 'back':
      return state.current > 0 ? { ...state, current: state.current - 1 } : state;
    case 'goTo': {
      const index = clampIndex(action.index, questions);
      return index === state.current ? state : { ...state, current: index };
    }
    case 'toggleCollapsed':
      return { ...state, collapsed: !state.collapsed };
    default:
      return state;
  }
}

/**
 * The reply for the whole card, or `null` while a question is still open.
 * One question goes as its bare answer; several go one line each as
 * `header or question: answer`, as the dashboard sends them. A skipped
 * question carries `skippedText` so the agent knows to choose for it.
 */
export function formatQuestionAnswers(
  questions: HitlCardQuestion[],
  answers: QuestionAnswer[],
  skippedText: string,
): string | null {
  const lines: string[] = [];
  for (let i = 0; i < questions.length; i += 1) {
    const question = questions[i];
    const answer = answers[i] ?? EMPTY_ANSWER;
    const text = answer.skipped ? skippedText : answerText(question, answer);
    if (text === null) {
      return null;
    }
    if (questions.length === 1) {
      return text.slice(0, QUESTION_ANSWER_MAX);
    }
    lines.push(`${question.header?.trim() || question.question}: ${text}`);
  }
  if (lines.length === 0) {
    return null;
  }
  return lines.join('\n').slice(0, QUESTION_ANSWER_MAX);
}
