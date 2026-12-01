import { describe, it, expect } from 'vitest';
import { introMachine, readinessMachine, dealMachine, TransitionError, StateMachine } from '../src';

/**
 * ADR-018: every allowed and blocked step. For each machine we list the allowed
 * moves explicitly and check every other pair is refused.
 */
function checkAll<S extends string>(m: StateMachine<S>, allowed: [S, S][]) {
  const allowedSet = new Set(allowed.map(([a, b]) => `${a}>${b}`));
  for (const from of m.states) {
    for (const to of m.states) {
      const key = `${from}>${to}`;
      if (allowedSet.has(key)) {
        expect(m.canTransition(from, to), key).toBe(true);
        expect(() => m.assertTransition(from, to)).not.toThrow();
      } else {
        expect(m.canTransition(from, to), key).toBe(false);
        expect(() => m.assertTransition(from, to)).toThrow(TransitionError);
      }
    }
  }
}

describe('introduction machine', () => {
  it('allows exactly the listed moves', () =>
    checkAll(introMachine, [
      ['suggested', 'sent'], ['suggested', 'cancelled'],
      ['sent', 'accepted'], ['sent', 'declined'], ['sent', 'expired'],
      ['accepted', 'meeting_booked'], ['accepted', 'passed'],
      ['meeting_booked', 'meeting_held'], ['meeting_booked', 'accepted'], ['meeting_booked', 'passed'],
      ['meeting_held', 'due_diligence'], ['meeting_held', 'term_sheet'], ['meeting_held', 'closed'], ['meeting_held', 'passed'],
      ['due_diligence', 'term_sheet'], ['due_diligence', 'passed'],
      ['term_sheet', 'closed'], ['term_sheet', 'passed'],
    ]));

  it('treats declined as final', () => expect(introMachine.isTerminal('declined')).toBe(true));
});

describe('readiness machine (ADR-016)', () => {
  it('allows exactly the listed moves', () =>
    checkAll(readinessMachine, [
      ['paid', 'documents_uploaded'], ['paid', 'cancelled'],
      ['documents_uploaded', 'ai_prechecked'], ['documents_uploaded', 'reviewer_assigned'], ['documents_uploaded', 'cancelled'],
      ['ai_prechecked', 'reviewer_assigned'], ['ai_prechecked', 'cancelled'],
      ['reviewer_assigned', 'in_review'], ['reviewer_assigned', 'cancelled'],
      ['in_review', 'passed'], ['in_review', 'not_passed'],
      ['not_passed', 'recheck_requested'],
      ['recheck_requested', 'documents_uploaded'],
    ]));

  it('cannot be cancelled once review has started', () => {
    expect(readinessMachine.canTransition('in_review', 'cancelled')).toBe(false);
  });
});

describe('deal machine (ADR-015)', () => {
  it('allows exactly the listed moves', () =>
    checkAll(dealMachine, [
      ['reported', 'investor_confirmed'], ['reported', 'disputed'], ['reported', 'cancelled'],
      ['investor_confirmed', 'invoiced'], ['investor_confirmed', 'disputed'],
      ['invoiced', 'paid'], ['invoiced', 'disputed'], ['invoiced', 'cancelled'],
      ['disputed', 'reported'], ['disputed', 'investor_confirmed'], ['disputed', 'invoiced'], ['disputed', 'cancelled'],
    ]));

  it('cannot skip investor confirmation', () => {
    expect(dealMachine.canTransition('reported', 'invoiced')).toBe(false);
  });
});
