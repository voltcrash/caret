import { describe, it, expect } from "vite-plus/test";
import {
  capitalizeFirstLetterOfEachWord,
  removeLanguageSize,
  splitIntoCharacters,
} from "../src/strings";

describe("strings", () => {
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
