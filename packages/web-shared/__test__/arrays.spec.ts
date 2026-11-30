import { describe, it, expect } from "vite-plus/test";
import {
  nthElementFromArray,
  randomElementFromArray,
  shuffle,
} from "../src/arrays";

describe("shuffle", () => {
  it("keeps every element", () => {
    const arr = [1, 2, 3, 4, 5, 6];
    shuffle(arr);
    expect([...arr].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("randomElementFromArray", () => {
  it("returns an element of the array", () => {
    const arr = ["a", "b", "c"];
    for (let i = 0; i < 20; i++) {
      expect(arr).toContain(randomElementFromArray(arr));
    }
  });
});

describe("nthElementFromArray", () => {
  it("supports negative indexes", () => {
    expect(nthElementFromArray([1, 2, 3], 0)).toBe(1);
    expect(nthElementFromArray([1, 2, 3], -1)).toBe(3);
    expect(nthElementFromArray([1, 2, 3], -4)).toBeUndefined();
  });
});
