# Architecture

## High-Level Pipeline

`@trysac/linear-regex` processes regular expressions in four pure, deterministic stages:

1. **Parser (`src/parser/`)** — Parses pattern strings and flags into an immutable `AstRoot`. Rejects unsupported backtracking constructs (backreferences `\1`..`\9`, lookarounds `(?=...)`, `(?!...)`, `(?<=...)`, `(?<!...)`) with `UnsupportedFeatureError` (`UNSUPPORTED_FEATURE`), malformed syntax with `RegexSyntaxError` (`PARSE_ERROR`), and patterns exceeding `maxPatternLength` (default 4,096) or `maxDepth` (default 64) with `LimitExceededError` (`LIMIT_EXCEEDED`).
2. **Thompson NFA Builder (`src/nfa/`)** — Compiles the `AstRoot` into an `NfaGraph` with epsilon transitions, inclusive Unicode code-point range transitions, zero-width anchor assertions, and capture slot boundary markers.
3. **Dual Execution Engine (`src/engine/`)** — Executes the `NfaGraph` over UTF-16 strings decoded by Unicode code point:
   - **Lazy DFA**: Used for boolean `test()` and uncaptured matching when the pattern contains no word-boundary assertions inside loops that require submatch disambiguation. Determinises NFA state sets on demand and caches transitions in a bounded LRU table (`maxDfaStates`, default 10,000).
   - **Pike VM**: Simulates non-deterministic threads in lockstep per code point, maintaining leftmost-first priority and capture slot indices. Invoked automatically when submatch captures are needed or if the lazy DFA evicts states beyond its budget.
4. **Public API (`src/api/` & `src/index.ts`)** — Exposes `compile()` and `replace()`, returning a `LinearRegex` object with `test()`, `exec()`, `matchAll()`, `replace()`, and `lastStats()`.
5. **Conformance Harness (`src/conformance/`)** — Provides a deterministic PRNG (`SeededRng`) and grammar-based corpus generator (`generateConformanceCorpus`) alongside `runDifferentialConformance` to compare match results, indices, and capture groups against `re2-wasm`.
