# Project Record — `@trysac/linear-regex`

## Overview

`@trysac/linear-regex` is a zero-runtime-dependency TypeScript regular expression engine providing guaranteed $O(n)$ matching time complexity in the length of the input string. It implements a dual-engine architecture combining a lazy deterministic finite automaton (DFA) with an LRU state cache and a Thompson/Pike virtual machine (Pike VM) for full submatch and named capture extraction.

## Goals

- Eliminate catastrophic backtracking (ReDoS) by structural design and strict resource limits.
- Support the practical RE2-compatible regular expression subset (alternation, concatenation, quantifiers `*`, `+`, `?`, `{m,n}`, greedy and non-greedy modes, character classes, escape classes `\d`, `\w`, `\s`, anchors `^`, `$`, `\b`, `\B`, non-capturing and named capturing groups, and inline/compile flags `i`, `m`, `s`, `U`).
- Operate on full Unicode code points (UTF-16 astral plane surrogate pairs decoded as single code points).
- Verify semantic conformance against `re2-wasm` across 50,000 seeded random pattern and input pairs.

## Module Structure

| Module | Path | Responsibility |
|---|---|---|
| `parser` | `src/parser/` | Error classes, regex lexer/parser, RE2 subset validation, pattern length and AST depth enforcement |
| `nfa` | `src/nfa/` | Thompson NFA construction with epsilon transitions, code-point ranges, anchors, and capture slots |
| `engines` | `src/engine/` | Dual execution engine: lazy DFA with bounded LRU cache and Pike VM fallback for captures |
| `api` | `src/api/` | Public `LinearRegex` facade, `compile()`, `replace()`, `matchAll()`, and `lastStats()` telemetry |
| `conformance` | `src/conformance/` | Seeded corpus generator and differential conformance harness against `re2-wasm` |

## Line comparison metrics

| Metric | Value | Notes |
|---|---|---|
