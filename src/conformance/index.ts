import { compile } from "../api/index.js";
import { LimitExceededError } from "../parser/index.js";
import type { CompileOptions, RegexMatch } from "../../interfaces/types.js";

/**
 * Default maximum number of generated conformance pairs per run.
 */
export const DEFAULT_MAX_CONFORMANCE_PAIRS = 100_000;

/**
 * Default maximum input length for conformance evaluation.
 */
export const DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH = 4096;

/**
 * Options for generating a seeded corpus of regex patterns and input strings.
 */
export interface CorpusOptions {
  readonly count: number;
  readonly seed?: number;
  readonly maxPatternDepth?: number;
  readonly maxInputLength?: number;
}

/**
 * A single generated pattern and input test case.
 */
export interface ConformancePair {
  readonly pattern: string;
  readonly flags: string;
  readonly input: string;
}

/**
 * Normalised match representation emitted by an oracle engine (such as re2-wasm).
 */
export interface OracleMatchResult {
  readonly matched: boolean;
  readonly match?: string;
  readonly index?: number;
  readonly captures?: readonly (string | undefined)[];
  readonly groups?: Readonly<Record<string, string | undefined>>;
}

/**
 * Oracle adapter function that runs a pattern, flags, and input string.
 */
export type OracleRunner = (
  pattern: string,
  flags: string,
  input: string,
) => OracleMatchResult;

/**
 * Record of a single discrepancy between LinearRegex and the oracle.
 */
export interface DiscrepancyRecord {
  readonly pairIndex: number;
  readonly pattern: string;
  readonly flags: string;
  readonly input: string;
  readonly actual: OracleMatchResult;
  readonly expected: OracleMatchResult;
}

/**
 * Aggregate report from a differential conformance run.
 */
export interface ConformanceReport {
  readonly total: number;
  readonly agreed: number;
  readonly disagreed: number;
  readonly agreementPercentage: number;
  readonly discrepancies: readonly DiscrepancyRecord[];
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) so conformance corpora are reproducible across platforms.
 */
export class SeededRng {
  private state: number;

  public constructor(seed = 0x5eed_cafe) {
    this.state = seed >>> 0;
  }

  /**
   * Returns a float in [0, 1).
   */
  public nextFloat(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Returns an integer in [min, max] inclusive.
   */
  public nextInt(min: number, max: number): number {
    if (max <= min) {
      return min;
    }
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  /**
   * Picks a random element from a non-empty readonly array.
   */
  public pick<T>(items: readonly T[]): T {
    const idx = this.nextInt(0, items.length - 1);
    return items[idx] as T;
  }
}

const ALPHABET = ["a", "b", "c", "d", "0", "1", "2", "_", " "] as const;
const CHAR_CLASSES = [
  "[a-c]",
  "[0-2]",
  "[^a]",
  "[^0-2]",
  "\\d",
  "\\w",
  "\\s",
  ".",
] as const;
const QUANTIFIERS = ["", "*", "+", "?", "{1,2}", "{0,3}"] as const;

interface GeneratedRegex {
  readonly pattern: string;
  readonly sampleMatch: string;
}

function buildSubpattern(
  rng: SeededRng,
  depth: number,
  maxDepth: number,
  groupCounter: { count: number },
): GeneratedRegex {
  if (depth >= maxDepth || rng.nextInt(0, 3) === 0) {
    const atomChoice = rng.nextInt(0, 2);
    let atomPattern: string;
    let sample: string;
    if (atomChoice === 0) {
      const ch = rng.pick(ALPHABET).trim() || "a";
      atomPattern = ch;
      sample = ch;
    } else if (atomChoice === 1) {
      const cls = rng.pick(CHAR_CLASSES);
      atomPattern = cls;
      if (cls === "\\d" || cls === "[0-2]") {
        sample = "1";
      } else if (cls === "\\s") {
        sample = " ";
      } else if (cls === "[^a]") {
        sample = "b";
      } else {
        sample = "a";
      }
    } else {
      const lit = `${rng.pick(["a", "b", "c"])}${rng.pick(["0", "1", "b"])}`;
      atomPattern = lit;
      sample = lit;
    }

    const quant = rng.pick(QUANTIFIERS);
    if (quant === "" || quant === "+" || quant === "{1,2}") {
      return { pattern: `${atomPattern}${quant}`, sampleMatch: sample };
    }
    return {
      pattern: `${atomPattern}${quant}`,
      sampleMatch: rng.nextInt(0, 1) === 1 ? sample : "",
    };
  }

  const kind = rng.nextInt(0, 2);
  if (kind === 0) {
    const left = buildSubpattern(rng, depth + 1, maxDepth, groupCounter);
    const right = buildSubpattern(rng, depth + 1, maxDepth, groupCounter);
    return {
      pattern: `${left.pattern}${right.pattern}`,
      sampleMatch: `${left.sampleMatch}${right.sampleMatch}`,
    };
  }
  if (kind === 1) {
    const left = buildSubpattern(rng, depth + 1, maxDepth, groupCounter);
    const right = buildSubpattern(rng, depth + 1, maxDepth, groupCounter);
    const pickLeft = rng.nextInt(0, 1) === 0;
    return {
      pattern: `(?:${left.pattern}|${right.pattern})`,
      sampleMatch: pickLeft ? left.sampleMatch : right.sampleMatch,
    };
  }

  const inner = buildSubpattern(rng, depth + 1, maxDepth, groupCounter);
  const capturing = groupCounter.count < 4 && rng.nextInt(0, 1) === 1;
  const quant = rng.pick(["", "?", "+"] as const);
  if (capturing) {
    groupCounter.count += 1;
    return {
      pattern: `(${inner.pattern})${quant}`,
      sampleMatch: inner.sampleMatch,
    };
  }
  return {
    pattern: `(?:${inner.pattern})${quant}`,
    sampleMatch: inner.sampleMatch,
  };
}

function buildRandomInput(rng: SeededRng, sampleMatch: string, maxInputLength: number): string {
  const prefixLen = rng.nextInt(0, Math.min(4, maxInputLength));
  const suffixLen = rng.nextInt(0, Math.min(4, maxInputLength));
  let prefix = "";
  for (let i = 0; i < prefixLen; i++) {
    prefix += rng.pick(ALPHABET);
  }
  let suffix = "";
  for (let i = 0; i < suffixLen; i++) {
    suffix += rng.pick(ALPHABET);
  }
  const raw =
    rng.nextInt(0, 2) === 0
      ? `${prefix}${ suffix }`
      : `${prefix}${sampleMatch}${suffix}`;
  return raw.slice(0, maxInputLength);
}

/**
 * Generates a deterministic array of regex pattern and input pairs from the RE2-compatible subset.
 */
export function generateConformanceCorpus(options: CorpusOptions): readonly ConformancePair[] {
  const count = options.count;
  if (!Number.isInteger(count) || count < 0 || count > DEFAULT_MAX_CONFORMANCE_PAIRS) {
    throw new LimitExceededError(
      `Conformance corpus count ${String(count)} is outside allowed range [0, ${DEFAULT_MAX_CONFORMANCE_PAIRS}]`,
    );
  }
  const maxPatternDepth = options.maxPatternDepth ?? 3;
  if (maxPatternDepth < 1 || maxPatternDepth > 10) {
    throw new LimitExceededError(
      `maxPatternDepth ${String(maxPatternDepth)} is outside allowed range [1, 10]`,
    );
  }
  const maxInputLength = options.maxInputLength ?? 16;
  if (maxInputLength < 1 || maxInputLength > DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH) {
    throw new LimitExceededError(
      `maxInputLength ${String(maxInputLength)} is outside allowed range [1, ${DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH}]`,
    );
  }

  const rng = new SeededRng(options.seed ?? 42);
  const pairs: ConformancePair[] = [];

  for (let i = 0; i < count; i++) {
    const groupCounter = { count: 0 };
    const generated = buildSubpattern(rng, 0, maxPatternDepth, groupCounter);
    const anchorChoice = rng.nextInt(0, 5);
    let pattern = generated.pattern;
    if (anchorChoice === 1) {
      pattern = `^${pattern}`;
    } else if (anchorChoice === 2) {
      pattern = `${pattern}$`;
    } else if (anchorChoice === 3) {
      pattern = `^${pattern}$`;
    }
    const flags = rng.nextInt(0, 4) === 0 ? "i" : "";
    const input = buildRandomInput(rng, generated.sampleMatch, maxInputLength);
    pairs.push({ pattern, flags, input });
  }

  return pairs;
}

/**
 * Converts a LinearRegex `RegexMatch | null` into a normalised `OracleMatchResult`.
 */
export function normalizeLinearMatch(match: RegexMatch | null): OracleMatchResult {
  if (match === null) {
    return { matched: false };
  }
  return {
    matched: true,
    match: match.match,
    index: match.index,
    captures: [...match.captures],
    groups: { ...match.groups },
  };
}

/**
 * Checks whether two normalised match results agree on match, index, and captures.
 */
export function matchesAgree(actual: OracleMatchResult, expected: OracleMatchResult): boolean {
  if (actual.matched !== expected.matched) {
    return false;
  }
  if (!actual.matched) {
    return true;
  }
  if (actual.match !== expected.match || actual.index !== expected.index) {
    return false;
  }
  const actualCaptures = actual.captures ?? [];
  const expectedCaptures = expected.captures ?? [];
  if (actualCaptures.length !== expectedCaptures.length) {
    return false;
  }
  for (let i = 0; i < actualCaptures.length; i++) {
    if (actualCaptures[i] !== expectedCaptures[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluates a corpus of pattern/input pairs against both LinearRegex and an external oracle.
 * Caps stored discrepancies at `maxDiscrepancies` (default 50) to bound memory usage.
 */
export function runDifferentialConformance(
  pairs: readonly ConformancePair[],
  oracle: OracleRunner,
  compileOptions?: CompileOptions,
  maxDiscrepancies = 50,
): ConformanceReport {
  if (pairs.length > DEFAULT_MAX_CONFORMANCE_PAIRS) {
    throw new LimitExceededError(
      `Cannot evaluate ${pairs.length} pairs; maximum is ${DEFAULT_MAX_CONFORMANCE_PAIRS}`,
    );
  }

  let agreed = 0;
  let disagreed = 0;
  const discrepancies: DiscrepancyRecord[] = [];

  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i] as ConformancePair;
    if (pair.input.length > DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH) {
      throw new LimitExceededError(
        `Input at index ${i} exceeds maximum length ${DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH}`,
      );
    }
    const regex = compile(pair.pattern, pair.flags, compileOptions);
    const actual = normalizeLinearMatch(regex.exec(pair.input));
    const expected = oracle(pair.pattern, pair.flags, pair.input);

    if (matchesAgree(actual, expected)) {
      agreed += 1;
    } else {
      disagreed += 1;
      if (discrepancies.length < maxDiscrepancies) {
        discrepancies.push({
          pairIndex: i,
          pattern: pair.pattern,
          flags: pair.flags,
          input: pair.input,
          actual,
          expected,
        });
      }
    }
  }

  const total = pairs.length;
  const agreementPercentage = total === 0 ? 100 : (agreed / total) * 100;

  return {
    total,
    agreed,
    disagreed,
    agreementPercentage,
    discrepancies,
  };
}

/**
 * Formats a human-readable summary line reporting the agreement percentage.
 */
export function formatConformanceSummary(report: ConformanceReport): string {
  return `Conformance agreement: ${report.agreementPercentage.toFixed(2)}% (${report.agreed}/${report.total} pairs agreed)`;
}
