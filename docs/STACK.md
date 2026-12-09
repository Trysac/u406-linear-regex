# Technology Stack

## Runtime

- **Node.js**: 20+ (ES2022 modules)
- **Language**: TypeScript (strict mode, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` compatible)
- **Runtime Dependencies**: None (`0` production dependencies)

## Development & Verification Dependencies

- **`vitest`** (`@vitest/coverage-v8`): Unit, property, and conformance test runner with V8 coverage enforcement (>= 85%).
- **`fast-check`**: Property-based testing library used in `test/conformance/conformance.test.ts`.
- **`re2-wasm`**: WebAssembly build of Google RE2 used as the differential reference oracle in `test/conformance/re2.conformance.test.ts`.
- **`@biomejs/biome`**: Linter and formatter.
