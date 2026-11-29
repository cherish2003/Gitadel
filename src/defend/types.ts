/** Defend mode: a function, its spec, hidden goblins (mutants) and the trains (tests) the player builds to catch them. */

export type Value = number | string | boolean | null | Value[] | { [key: string]: Value };

/** One input the player can put on a train: a value for one parameter, with a plain-words label. */
export interface InputCard {
  label: string;
  value: Value;
}

export interface Param {
  name: string;
  cards: InputCard[];
}

/** A goblin: a small edit of one line (the first occurrence of `from` becomes `to`). */
export interface Mutant {
  id: string;
  line: number;
  from: string;
  to: string;
  /** What the goblin does, revealed when it is caught or escapes. */
  label: string;
  /** Nudge shown for an escaped goblin. */
  hint: string;
}

export interface Level {
  id: string;
  chapter: string;
  title: string;
  /** The function's name (it must be declared in `source`). */
  fn: string;
  /** The correct implementation, one statement per line, braces on every block. */
  source: string;
  /** What the function must do: the player derives expected values from these rules, not from the code. */
  spec: string[];
  params: Param[];
  output: 'number' | 'string' | 'boolean';
  /** Trains allowed for the third star. */
  budget: number;
  mutants: Mutant[];
  /**
   * A real bug shipped in the code (an edit like a goblin): the player sees and runs the buggy code; the third
   * star is for a test, written from the spec, that fails on it.
   */
  bug?: Omit<Mutant, 'id' | 'hint'>;
  lesson: string;
}

/** What a train checks at the end of the line. */
export type Check = { kind: 'returns'; value: Value } | { kind: 'throws' };

/** A test: one card per parameter, and a check. */
export interface Train {
  args: Value[];
  /** Card index per parameter (for labels). */
  cards: number[];
  check: Check;
  /** The expected value was copied from what the code returns (a snapshot), not worked out from the spec. */
  snapshot?: boolean;
}

export interface RunResult {
  value?: Value;
  error?: string;
  /** The hit budget ran out (an endless loop). */
  timeout?: boolean;
  /** Hits per line (index = line - 1); null = line not instrumented. */
  hits: (number | null)[];
}
