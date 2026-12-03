import { describe, it, expect } from "vite-plus/test";
import {
  capitalizeFirstLetterOfEachWord,
  cleanTypographySymbols,
  removeLanguageSize,
  splitIntoCharacters,
} from "../src/strings";

describe("strings", () => {
  it("replaces typographic quotes and punctuation with ASCII", () => {
    expect(
      cleanTypographySymbols(
        "\u201Ehi\u201C \u201Aok\u2018 a,b \u1FBD\u2014x\u2026",
      ),
    ).toBe(`"hi" ,ok' a,b '-x...`);
  });

  it("capitalizes each word", () => {
    expect(capitalizeFirstLetterOfEachWord("hello  big world")).toBe(
      "Hello Big World",
    );
  });

  it("removes the language size", () => {
    expect(removeLanguageSize("english_10k")).toBe("english");
    expect(removeLanguageSize("english")).toBe("english");
    expect(removeLanguageSize("code_c++")).toBe("code_c++");
  });

  it("splits characters outside of the bmp", () => {
    expect(splitIntoCharacters("abc")).toEqual(["a", "b", "c"]);
    expect(splitIntoCharacters("t𐑩e")).toEqual(["t", "𐑩", "e"]);
  });
});
