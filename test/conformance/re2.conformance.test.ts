import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatConformanceSummary,
  generateConformanceCorpus,
  type OracleRunner,
  runDifferentialConformance,
} from "../../src/conformance/index.js";

type Re2Ctor = new (
  pattern: string,
  flags?: string,
) => {
  exec(str: string): RegExpExecArray | null;
  // re2-wasm keeps each compiled pattern in a fixed 16 MiB WebAssembly heap; the embind
  // wrapper must be deleted or 50000 patterns exhaust it.
  wrapper?: { delete?: () => void };
};

async function loadRe2Ctor(): Promise<Re2Ctor | null> {
  try {
    const mod = (await import("re2-wasm")) as unknown as {
      RE2?: Re2Ctor;
      default?: { RE2?: Re2Ctor } | Re2Ctor;
    };
    if (typeof mod.RE2 === "function") {
      return mod.RE2;
    }
    if (typeof mod.default === "function") {
      return mod.default;
    }
    if (mod.default && typeof mod.default.RE2 === "function") {
      return mod.default.RE2;
    }
    return null;
  } catch {
    return null;
  }
}

describe("RE2-WASM Differential Conformance (50000 seeded pairs)", () => {
  it("compares 50000 seeded random pattern and input pairs from the subset with re2-wasm and achieves at least 99 percent agreement", async (ctx) => {
    const RE2 = await loadRe2Ctor();
    if (!RE2) {
      ctx.skip();
      return;
    }

    const oracle: OracleRunner = (pattern, flags, input) => {
      const re2Flags = flags.includes("u") ? flags : `${flags}u`;
      const rx = new RE2(pattern, re2Flags);
      try {
        const match = rx.exec(input);
        if (!match) {
          return { matched: false };
        }
        return {
          matched: true,
          match: match[0],
          index: match.index,
          captures: match.slice(1),
          groups: match.groups ? { ...match.groups } : {},
        };
      } finally {
        rx.wrapper?.delete?.();
      }
    };

    const corpus = generateConformanceCorpus({
      count: 50000,
      seed: 20250225,
      maxPatternDepth: 3,
      maxInputLength: 16,
    });

    expect(corpus.length).toBe(50000);

    const report = runDifferentialConformance(corpus, oracle);
    const summary = formatConformanceSummary(report);
    console.info(summary);

    expect(report.total).toBe(50000);
    expect(report.agreementPercentage).toBeGreaterThanOrEqual(99);
  }, 120_000);

  it("verifies docs/PROJECT.md contains section heading 'Line comparison metrics' with empty results table", () => {
    const projectDocPath = resolve(process.cwd(), "docs/PROJECT.md");
    const content = readFileSync(projectDocPath, "utf8");
    expect(content).toContain("## Line comparison metrics");
    expect(content).toContain("| Metric | Value | Notes |");
    expect(content).toContain("|---|---|---|");
  });
});
