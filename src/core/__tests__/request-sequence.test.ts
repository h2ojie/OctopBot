import { createRequestSequence, type RequestTicket } from '../request-sequence';

/** Writes `value` when the ticket may still apply, the way a screen does. */
function applier() {
  const applied: string[] = [];
  const apply = (ticket: RequestTicket, value: string) => {
    if (ticket.isCurrent()) {
      ticket.markApplied();
      applied.push(value);
    }
  };
  return { applied, apply };
}

describe('createRequestSequence', () => {
  it('reports only the newest started request as latest', () => {
    const seq = createRequestSequence();
    const first = seq.begin();
    expect(first.isLatest()).toBe(true);
    const second = seq.begin();
    expect(first.isLatest()).toBe(false);
    expect(second.isLatest()).toBe(true);
    // Started-later still matters for isLatest, while isCurrent waits for a write.
    expect(first.isCurrent()).toBe(true);
  });

  it('drops an older reply that lands after a newer one applied', () => {
    const seq = createRequestSequence();
    const { applied, apply } = applier();
    const slow = seq.begin();
    const fast = seq.begin();
    apply(fast, 'new');
    apply(slow, 'old');
    expect(applied).toEqual(['new']);
  });

  it('applies replies that land in start order', () => {
    const seq = createRequestSequence();
    const { applied, apply } = applier();
    const first = seq.begin();
    const second = seq.begin();
    apply(first, 'old');
    apply(second, 'new');
    expect(applied).toEqual(['old', 'new']);
  });

  it('keeps an older reply when every newer request failed', () => {
    const seq = createRequestSequence();
    const { applied, apply } = applier();
    const slow = seq.begin();
    seq.begin(); // fails: never marks itself applied
    seq.begin(); // fails too
    apply(slow, 'old');
    expect(applied).toEqual(['old']);
  });

  it('tracks keys independently', () => {
    const seq = createRequestSequence();
    const a = seq.begin('a');
    const b = seq.begin('b');
    seq.begin('a').markApplied();
    expect(a.isCurrent()).toBe(false);
    expect(b.isCurrent()).toBe(true);
  });

  it('reports requests that started after a ticket and applied', () => {
    const seq = createRequestSequence();
    const tree = seq.begin('tree');
    const agent = seq.begin('agent');
    expect(seq.appliedSince('agent', tree)).toBe(false);
    agent.markApplied();
    expect(seq.appliedSince('agent', tree)).toBe(true);
    const laterTree = seq.begin('tree');
    expect(seq.appliedSince('agent', laterTree)).toBe(false);
  });

  it('does not let a superseded ticket mark itself applied', () => {
    const seq = createRequestSequence();
    const tree = seq.begin('tree');
    const agent = seq.begin('agent');
    const newer = seq.begin('agent');
    newer.markApplied();
    agent.markApplied();
    expect(seq.appliedSince('agent', tree)).toBe(true);
    expect(newer.isCurrent()).toBe(true);
  });

  it('invalidates everything in flight on reset', () => {
    const seq = createRequestSequence();
    const a = seq.begin();
    const b = seq.begin('b');
    b.markApplied();
    seq.reset();
    expect(a.isLatest()).toBe(false);
    expect(a.isCurrent()).toBe(false);
    expect(b.isCurrent()).toBe(false);
    a.markApplied();
    expect(seq.appliedSince('', b)).toBe(false);
    expect(seq.appliedSince('b', a)).toBe(false);
    const next = seq.begin();
    expect(next.isLatest()).toBe(true);
    expect(next.isCurrent()).toBe(true);
    expect(next.id).toBeGreaterThan(b.id);
  });
});
