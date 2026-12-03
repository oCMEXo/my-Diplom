import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { codeTokens, detectLanguage, featureIndex, type LanguageModel } from "@collab/shared";
import { confidentGuess } from "./language-guess";

const here = path.dirname(fileURLToPath(import.meta.url));
const model = JSON.parse(readFileSync(path.resolve(here, "../../public/language-model.json"), "utf8")) as LanguageModel;
const parity = JSON.parse(readFileSync(path.resolve(here, "../../../../ml/results/parity.json"), "utf8")) as {
  text: string;
  language: string;
  probability: number;
}[];
const loaded = { model, index: featureIndex(model) };

describe("language model in the browser", () => {
  it("splits code into the same tokens as the Python training code", () => {
    expect(codeTokens("def f(x):\n    return x => 42")).toEqual(["def", "f", "(", "x", "):", "return", "x", "=>", "42"]);
    expect(codeTokens("#include <stdio.h>")).toEqual(["#", "include", "<", "stdio", ".", "h", ">"]);
  });

  it("gives the same answers as scikit-learn on test snippets", () => {
    expect(parity.length).toBeGreaterThan(20);
    for (const sample of parity) {
      const guess = detectLanguage(model, sample.text, loaded.index);
      expect(guess?.language, sample.text.slice(0, 60)).toBe(sample.language);
      expect(guess!.probability).toBeCloseTo(sample.probability, 3);
    }
  });

  it("stays quiet for very short text", () => {
    expect(confidentGuess(loaded, "x = 1")).toBeNull();
  });

  it("suggests a language for typical code", () => {
    const python = "def total(items):\n    result = 0\n    for item in items:\n        result += item.price\n    return result\n";
    expect(confidentGuess(loaded, python)?.language).toBe("python");
  });
});
