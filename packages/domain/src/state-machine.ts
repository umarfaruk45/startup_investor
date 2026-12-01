/**
 * Tiny, explicit state machines. Every allowed move is listed; anything else
 * throws. ADR-018 requires tests for every allowed and blocked step.
 */
export class TransitionError extends Error {
  constructor(
    public readonly machine: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`${machine}: transition ${from} -> ${to} is not allowed`);
    this.name = 'TransitionError';
  }
}

export interface StateMachine<S extends string> {
  readonly name: string;
  readonly states: readonly S[];
  readonly transitions: Readonly<Record<S, readonly S[]>>;
  canTransition(from: S, to: S): boolean;
  assertTransition(from: S, to: S): void;
  nextStates(from: S): readonly S[];
  isTerminal(state: S): boolean;
}

export function defineMachine<S extends string>(
  name: string,
  transitions: Record<S, readonly S[]>,
): StateMachine<S> {
  const states = Object.keys(transitions) as S[];
  return {
    name,
    states,
    transitions,
    canTransition: (from, to) => (transitions[from] ?? []).includes(to),
    assertTransition(from, to) {
      if (!(transitions[from] ?? []).includes(to)) throw new TransitionError(name, from, to);
    },
    nextStates: (from) => transitions[from] ?? [],
    isTerminal: (state) => (transitions[state] ?? []).length === 0,
  };
}
