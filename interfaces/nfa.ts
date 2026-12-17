import type { AstRoot } from "./ast.js";

export interface NfaTransition {
  readonly fromState: number;
  readonly toState: number;
  readonly kind: "epsilon" | "range" | "anchor";
  readonly min?: number;
  readonly max?: number;
  readonly anchorKind?:
    | "start_line"
    | "end_line"
    | "start_text"
    | "end_text"
    | "word_boundary"
    | "not_word_boundary";
  readonly captureSlot?: number;
  /**
   * ECMAScript empty-iteration check (RepeatMatcher): an optional quantifier iteration that ends at
   * the position where it started fails. `progressCheck` drops the thread when the register still
   * holds the current position, `progressMark` stores the current position, `progressClear` marks a
   * mandatory iteration (always passes the check). Applied in that order.
   */
  readonly progressCheck?: number;
  readonly progressMark?: number;
  readonly progressClear?: number;
}

export interface NfaGraph {
  readonly startState: number;
  readonly matchState: number;
  readonly stateCount: number;
  readonly captureCount: number;
  /** Number of progress registers used by `progressCheck` / `progressMark` / `progressClear`. */
  readonly progressCount?: number;
  readonly groupNames: ReadonlyMap<string, number>;
  readonly transitionsFrom: (state: number) => readonly NfaTransition[];
}

export declare function buildNfa(ast: AstRoot): NfaGraph;
