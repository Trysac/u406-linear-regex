# Security & Threat Model

## Threat Model

Untrusted callers may supply either malicious regular expression patterns or crafted input strings designed to trigger Regular Expression Denial of Service (ReDoS) or excessive memory allocation.

## Mitigations

- **Linear-Time Execution**: Both the lazy DFA and Pike VM advance monotonically one code point at a time without backtracking. Active NFA states per step are bounded by `stateCount`.
- **Pattern Size & Nesting Caps**:
  - `maxPatternLength` defaults to `4096` UTF-16 code units.
  - `maxDepth` defaults to `64` nested groups/quantifiers.
  - Bounded repetitions `{m,n}` are capped at `1000` to prevent NFA state explosion.
- **Bounded DFA Cache**:
  - `maxDfaStates` defaults to `10000` states with LRU eviction and seamless fallback to the Pike VM.
- **Safe Error Reporting**:
  - All library errors inherit from `LinearRegexError` with a stable machine-readable `code` (`UNSUPPORTED_FEATURE`, `PARSE_ERROR`, `LIMIT_EXCEEDED`) and truncate any echoed snippet to under 200 characters.
