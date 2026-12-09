# Testing Strategy

## Test Tiers

1. **Unit & Module Suites (`test/parser/`, `test/nfa/`, `test/engine/`, `test/api/`, `test/conformance/conformance.test.ts`)**
   - Executed on every local and CI run via `npm test`.
   - Validates AST parsing, error codes, Unicode astral code-point transitions, linear step scaling on pathological ReDoS patterns (`(a+)+$`, `(a|aa)*b`, etc.), lazy DFA LRU eviction fallback to Pike VM, and property-based invariants using `fast-check`.
2. **Differential Conformance Suite (`test/conformance/re2.conformance.test.ts`)**
   - Compares 50,000 seeded random pattern and input pairs generated from the supported RE2 subset against `re2-wasm`.
   - Asserts at least 99% agreement across `matched`, `index`, `match`, and `captures` and prints the agreement percentage.
   - Skips cleanly with `ctx.skip()` if `re2-wasm` is not present in a restricted environment.
