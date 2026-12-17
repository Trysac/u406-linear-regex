# Seeded Grammar-Based Differential Conformance Against RE2-WASM

Status: accepted (generated, pending human review)

## Context

To verify that our Thompson NFA, lazy DFA, and Pike VM match RE2 semantics across combinations of alternations, quantifiers, character classes, anchors, and capturing groups, we need a reproducible differential test suite that runs 50,000 pattern/input pairs against re2-wasm in CI while keeping local unit/property tests fast and deterministic.

## Decision

Implement a deterministic Mulberry32 PRNG and grammar-driven regex/input generator in src/conformance/index.ts, paired with a differential conformance runner that normalises match, index, and captures. Use fast-check for property testing in test/conformance/conformance.test.ts and run the 50,000-pair re2-wasm differential comparison in test/conformance/re2.conformance.test.ts.

## Consequences

Every conformance run is 100% deterministic for a given seed, memory usage is bounded by capping stored discrepancy records, and semantic agreement with RE2 (>= 99%) is continuously verified and reported.
