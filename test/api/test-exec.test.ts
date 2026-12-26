import { describe, expect, it } from "vitest";
import { compile } from "../../src/index.js";

/** Every string over `alphabet` with length 0 to `max`. */
function strings(alphabet: readonly string[], max: number): string[] {
  const all = [""];
  let last = [""];
  for (let n = 0; n < max; n++) {
    last = last.flatMap((s) => alphabet.map((c) => s + c));
    all.push(...last);
  }
  return all;
}

describe("test() agrees with exec() and with RegExp", () => {
  it.each([
    ["^a*", "b"],
    ["^", "b"],
    ["^b*", "ab"],
    ["^(?:ab)?", "ba"],
    ["\\b", "a"],
  ])("%s matches the empty string at the start of %j", (pattern, input) => {
    expect(compile(pattern).test(input)).toBe(true);
  });

  it("holds for every small pattern and input", () => {
    const atoms = ["a", "b", ".", "[^a]", "(?:ab)", "(?:a|b)"];
    const pieces = atoms.flatMap((a) => ["", "*", "+", "?", "*?"].map((q) => a + q));
    const bodies = [...pieces, ...pieces.flatMap((p) => ["a", "b*"].map((q) => p + q))];
    const inputs = strings(["a", "b", "\n"], 3);
    const wrong: string[] = [];
    for (const body of bodies) {
      for (const pattern of [body, `^${body}`, `${body}$`, `^${body}$`, `\\b${body}`]) {
        const mine = compile(pattern);
        for (const input of inputs) {
          const want = new RegExp(pattern, "u").exec(input);
          const got = mine.exec(input);
          if (
            mine.test(input) !== (want !== null) ||
            got?.index !== want?.index ||
            got?.match !== want?.[0]
          ) {
            wrong.push(`${pattern} on ${JSON.stringify(input)}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
