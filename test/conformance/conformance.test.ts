import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compile, replace } from "../../src/api/index.js";
import {
  type ConformancePair,
  DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH,
  DEFAULT_MAX_CONFORMANCE_PAIRS,
  formatConformanceSummary,
  generateConformanceCorpus,
  matchesAgree,
  normalizeLinearMatch,
  type OracleRunner,
  runDifferentialConformance,
  SeededRng,
} from "../../src/conformance/index.js";
import {
  LimitExceededError,
  RegexSyntaxError,
  UnsupportedFeatureError,
} from "../../src/parser/index.js";

const jsRegExpOracle: OracleRunner = (pattern, flags, input) => {
  const re = new RegExp(pattern, `${flags}u`);
  const res = re.exec(input);
  if (!res) {
    return { matched: false };
  }
  return {
    matched: true,
    match: res[0],
    index: res.index,
    captures: res.slice(1),
    groups: res.groups ? { ...res.groups } : {},
  };
};

describe("SeededRng", () => {
  it("produces deterministic sequences for the same seed", () => {
    const rng1 = new SeededRng(12345);
    const rng2 = new SeededRng(12345);
    for (let i = 0; i < 20; i++) {
      expect(rng1.nextInt(0, 100)).toBe(rng2.nextInt(0, 100));
    }
  });

  it("returns min when max <= min in nextInt", () => {
    const rng = new SeededRng(1);
    expect(rng.nextInt(5, 5)).toBe(5);
    expect(rng.nextInt(5, 3)).toBe(5);
  });

  it("uses default seed when none is provided", () => {
    const rng1 = new SeededRng();
    const rng2 = new SeededRng();
    expect(rng1.nextFloat()).toBe(rng2.nextFloat());
  });
});

describe("generateConformanceCorpus", () => {
  it("generates reproducible pairs from the subset", () => {
    const corpusA = generateConformanceCorpus({ count: 50, seed: 99 });
    const corpusB = generateConformanceCorpus({ count: 50, seed: 99 });
    expect(corpusA).toEqual(corpusB);
    expect(corpusA.length).toBe(50);
  });

  it("enforces count, maxPatternDepth, and maxInputLength limits", () => {
    expect(() => generateConformanceCorpus({ count: -1 })).toThrow(LimitExceededError);
    expect(() => generateConformanceCorpus({ count: DEFAULT_MAX_CONFORMANCE_PAIRS + 1 })).toThrow(
      LimitExceededError,
    );
    expect(() => generateConformanceCorpus({ count: 5, maxPatternDepth: 0 })).toThrow(
      LimitExceededError,
    );
    expect(() => generateConformanceCorpus({ count: 5, maxPatternDepth: 11 })).toThrow(
      LimitExceededError,
    );
    expect(() => generateConformanceCorpus({ count: 5, maxInputLength: 0 })).toThrow(
      LimitExceededError,
    );
    expect(() =>
      generateConformanceCorpus({
        count: 5,
        maxInputLength: DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH + 1,
      }),
    ).toThrow(LimitExceededError);
  });
});

describe("matchesAgree and normalizeLinearMatch", () => {
  it("compares matched, index, match, and captures accurately", () => {
    const noMatch = normalizeLinearMatch(null);
    expect(noMatch).toEqual({ matched: false });
    expect(matchesAgree({ matched: false }, { matched: false })).toBe(true);
    expect(matchesAgree({ matched: true, match: "a", index: 0 }, { matched: false })).toBe(false);
    expect(
      matchesAgree(
        { matched: true, match: "a", index: 0, captures: ["a"] },
        { matched: true, match: "a", index: 1, captures: ["a"] },
      ),
    ).toBe(false);
    expect(
      matchesAgree(
        { matched: true, match: "a", index: 0, captures: ["a"] },
        { matched: true, match: "a", index: 0, captures: ["a", undefined] },
      ),
    ).toBe(false);
    expect(
      matchesAgree(
        { matched: true, match: "a", index: 0, captures: ["a"] },
        { matched: true, match: "a", index: 0, captures: ["b"] },
      ),
    ).toBe(false);
    expect(
      matchesAgree(
        { matched: true, match: "a", index: 0 },
        { matched: true, match: "a", index: 0 },
      ),
    ).toBe(true);
  });
});

describe("runDifferentialConformance", () => {
  it("handles empty corpus with 100% agreement", () => {
    const report = runDifferentialConformance([], jsRegExpOracle);
    expect(report.total).toBe(0);
    expect(report.agreementPercentage).toBe(100);
    expect(formatConformanceSummary(report)).toContain("100.00% (0/0 pairs agreed)");
  });

  it("records discrepancies up to maxDiscrepancies cap", () => {
    const pairs: ConformancePair[] = [
      { pattern: "a+", flags: "", input: "aaa" },
      { pattern: "b+", flags: "", input: "bbb" },
      { pattern: "c+", flags: "", input: "ccc" },
    ];
    const brokenOracle: OracleRunner = () => ({ matched: false });
    const report = runDifferentialConformance(pairs, brokenOracle, undefined, 2);
    expect(report.total).toBe(3);
    expect(report.agreed).toBe(0);
    expect(report.disagreed).toBe(3);
    expect(report.discrepancies.length).toBe(2);
    expect(report.agreementPercentage).toBe(0);
  });

  it("rejects oversized corpus or oversized input string", () => {
    const badPair: ConformancePair = {
      pattern: "a",
      flags: "",
      input: "a".repeat(DEFAULT_MAX_CONFORMANCE_INPUT_LENGTH + 1),
    };
    expect(() => runDifferentialConformance([badPair], jsRegExpOracle)).toThrow(LimitExceededError);

    const fakeLargeArray = {
      length: DEFAULT_MAX_CONFORMANCE_PAIRS + 1,
    } as unknown as readonly ConformancePair[];
    expect(() => runDifferentialConformance(fakeLargeArray, jsRegExpOracle)).toThrow(
      LimitExceededError,
    );
  });

  // The engine implements RE2 semantics (docs/PROJECT.md, ADR 0006). JS RegExp differs on
  // empty quantifier iterations (ECMAScript RepeatMatcher), so the agreement floor is measured
  // against re2-wasm, the oracle the specification names.
  it("achieves high agreement on a 500-pair seeded subset against re2-wasm", async () => {
    const mod = (await import("re2-wasm")) as unknown as {
      RE2: new (
        pattern: string,
        flags?: string,
      ) => { exec(str: string): RegExpExecArray | null; wrapper?: { delete?: () => void } };
    };
    const re2Oracle: OracleRunner = (pattern, flags, input) => {
      const rx = new mod.RE2(pattern, `${flags}u`);
      try {
        const res = rx.exec(input);
        if (!res) {
          return { matched: false };
        }
        return {
          matched: true,
          match: res[0],
          index: res.index,
          captures: res.slice(1),
          groups: res.groups ? { ...res.groups } : {},
        };
      } finally {
        rx.wrapper?.delete?.();
      }
    };
    const corpus = generateConformanceCorpus({ count: 500, seed: 2025 });
    const report = runDifferentialConformance(corpus, re2Oracle);
    expect(report.agreementPercentage).toBeGreaterThanOrEqual(99);
  });
});

describe("fast-check property tests and architectural invariants", () => {
  it("satisfies match consistency between test(), exec(), and matchAll()", () => {
    const patternArb = fc.constantFrom(
      "a+",
      "(a|b)+",
      "\\d+",
      "[a-c]{1,3}",
      "^a.*b$",
      "(?:foo|bar)?baz",
    );
    const inputArb = fc.string({ maxLength: 30 });

    fc.assert(
      fc.property(patternArb, inputArb, (pattern, input) => {
        const rx = compile(pattern);
        const tested = rx.test(input);
        const execResult = rx.exec(input);
        const allMatches = [...rx.matchAll(input)];

        expect(tested).toBe(execResult !== null);
        if (execResult === null) {
          expect(allMatches.length).toBe(0);
        } else {
          expect(allMatches.length).toBeGreaterThanOrEqual(1);
          expect(allMatches[0]?.match).toBe(execResult.match);
          expect(allMatches[0]?.index).toBe(execResult.index);
        }
      }),
      { numRuns: 150, seed: 4242 },
    );
  });

  it("verifies literal substring searches match String.prototype.indexOf", () => {
    const safeLiteralArb = fc
      .array(fc.constantFrom("a", "b", "c", "1", "2", "3"), { minLength: 1, maxLength: 8 })
      .map((chars) => chars.join(""));
    const haystackArb = fc
      .array(fc.constantFrom("a", "b", "c", "1", "2", "3", "x", "y"), {
        minLength: 0,
        maxLength: 40,
      })
      .map((chars) => chars.join(""));

    fc.assert(
      fc.property(safeLiteralArb, haystackArb, (needle, haystack) => {
        const rx = compile(needle);
        const res = rx.exec(haystack);
        const expectedIdx = haystack.indexOf(needle);
        if (expectedIdx === -1) {
          expect(res).toBeNull();
        } else {
          expect(res).not.toBeNull();
          expect(res?.index).toBe(expectedIdx);
          expect(res?.match).toBe(needle);
        }
      }),
      { numRuns: 150, seed: 1337 },
    );
  });

  it("verifies core error and acceptance invariants across public API", () => {
    expect(() => compile("(a)\\1")).toThrow(UnsupportedFeatureError);
    expect(() => compile("(?=a)")).toThrow(UnsupportedFeatureError);
    expect(() => compile("[a-")).toThrow(RegexSyntaxError);
    expect(() => compile("(abc")).toThrow(RegexSyntaxError);
    expect(compile("^.$").test("\uD83D\uDE00")).toBe(true);
    expect(replace("hello world", "$2, $1", "(\\w+)\\s(\\w+)")).toBe("world, hello");
  });
});
