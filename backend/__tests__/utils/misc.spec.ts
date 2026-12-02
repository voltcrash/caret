import { describe, it, expect, afterAll, vi } from "vite-plus/test";
import * as Misc from "../../src/utils/misc";

describe("Misc Utils", () => {
  afterAll(() => {
    vi.useRealTimers();
  });

  describe("matchesAPattern", () => {
    const testCases = [
      {
        pattern: "eng.*",
        cases: ["english", "aenglish", "en", "eng"],
        expected: [true, false, false, true],
      },

      {
        pattern: "\\d+",
        cases: ["b", "2", "331", "1a"],
        expected: [false, true, true, false],
      },
      {
        pattern: "(hi|hello)",
        cases: ["hello", "hi", "hillo", "hi hello"],
        expected: [true, true, false, false],
      },
      {
        pattern: ".+",
        cases: ["a2", "b2", "c1", ""],
        expected: [true, true, true, false],
      },
    ];

    it.each(testCases)(
      "matchesAPattern with $pattern",
      ({ pattern, cases, expected }) => {
        cases.forEach((caseValue, index) => {
          expect(Misc.matchesAPattern(caseValue, pattern)).toBe(
            expected[index],
          );
        });
      },
    );

    it("compiles each pattern once", () => {
      const compile = vi.spyOn(globalThis, "RegExp");
      try {
        for (const text of ["english", "german", "english"]) {
          Misc.matchesAPattern(text, "memo-(english|german)?.*");
        }
        expect(compile).toHaveBeenCalledOnce();
      } finally {
        compile.mockRestore();
      }
    });
  });

  describe("kogascore", () => {
    const testCases = [
      {
        wpm: 214.8,
        acc: 93.04,
        timestamp: 1653586489000,
        expectedScore: 1214800930423111,
      },
      {
        wpm: 214.8,
        acc: 93.04,
        timestamp: 1653601763000,
        expectedScore: 1214800930407837,
      },
      {
        wpm: 199.37,
        acc: 97.69,
        timestamp: 1653588809000,
        expectedScore: 1199370976920791,
      },
      {
        wpm: 196.2,
        acc: 96.07,
        timestamp: 1653591901000,
        expectedScore: 1196200960717699,
      },
      {
        wpm: 196.205,
        acc: 96.075,
        timestamp: 1653591901000,
        expectedScore: 1196210960817699,
      },
      {
        // this one is particularly important - in JS 154.39 * 100 is equal to 15438.999999999998
        // thanks floating point errors!
        wpm: 154.39,
        acc: 96.14,
        timestamp: 1740333827000,
        expectedScore: 1154390961421373,
      },
    ];

    it.each(testCases)(
      "kogascore with wpm:$wpm, acc:$acc, timestamp:$timestamp = $expectedScore",
      ({ wpm, acc, timestamp, expectedScore }) => {
        expect(Misc.kogascore(wpm, acc, timestamp)).toBe(expectedScore);
      },
    );
  });

  describe("identity", () => {
    const testCases = [
      {
        input: "",
        expected: "string",
      },
      {
        input: {},
        expected: "object",
      },
      {
        input: 0,
        expected: "number",
      },
      {
        input: null,
        expected: "null",
      },
      {
        input: undefined,
        expected: "undefined",
      },
    ];
    it.each(testCases)(
      "identity with $input = $expected",
      ({ input, expected }) => {
        expect(Misc.identity(input)).toBe(expected);
      },
    );
  });

  describe("omit()", () => {
    it("should omit a single key", () => {
      const input = { a: 1, b: 2, c: 3 };
      const result = Misc.omit(input, ["b"]);
      expect(result).toEqual({ a: 1, c: 3 });
    });

    it("should omit multiple keys", () => {
      const input = { a: 1, b: 2, c: 3, d: 4 };
      const result = Misc.omit(input, ["a", "d"]);
      expect(result).toEqual({ b: 2, c: 3 });
    });

    it("should return the same object if no keys are omitted", () => {
      const input = { x: 1, y: 2 };
      const result = Misc.omit(input, []);
      expect(result).toEqual({ x: 1, y: 2 });
    });

    it("should not mutate the original object", () => {
      const input = { foo: "bar", baz: "qux" };
      const copy = { ...input };
      Misc.omit(input, ["baz"]);
      expect(input).toEqual(copy);
    });

    it("should ignore keys that do not exist", () => {
      const input = { a: 1, b: 2 };
      const result = Misc.omit(input, "c" as any); // allow a non-existing key
      expect(result).toEqual({ a: 1, b: 2 });
    });

    it("should work with different value types", () => {
      const input = {
        str: "hello",
        num: 123,
        bool: true,
        obj: { x: 1 },
        arr: [1, 2, 3],
      };
      const result = Misc.omit(input, ["bool", "arr"]);
      expect(result).toEqual({
        str: "hello",
        num: 123,
        obj: { x: 1 },
      });
    });
  });

  describe("isPlainObject", () => {
    it("should return true for plain objects", () => {
      expect(Misc.isPlainObject({})).toBe(true);
      expect(Misc.isPlainObject({ a: 1, b: 2 })).toBe(true);
      expect(Misc.isPlainObject(Object.create(Object.prototype))).toBe(true);
    });

    it("should return false for arrays", () => {
      expect(Misc.isPlainObject([])).toBe(false);
      expect(Misc.isPlainObject([1, 2, 3])).toBe(false);
    });

    it("should return false for null", () => {
      expect(Misc.isPlainObject(null)).toBe(false);
    });

    it("should return false for primitives", () => {
      expect(Misc.isPlainObject(123)).toBe(false);
      expect(Misc.isPlainObject("string")).toBe(false);
      expect(Misc.isPlainObject(true)).toBe(false);
      expect(Misc.isPlainObject(undefined)).toBe(false);
      expect(Misc.isPlainObject(Symbol("sym"))).toBe(false);
    });

    it("should return false for objects with different prototypes", () => {
      // oxlint-disable-next-line no-extraneous-class -- Constructor/function fixtures exercise runtime class/object detection.
      class MyClass {}
      expect(Misc.isPlainObject(new MyClass())).toBe(false);
      expect(Misc.isPlainObject(Object.create(null))).toBe(false);
      expect(Misc.isPlainObject(new Date())).toBe(false);
      expect(Misc.isPlainObject(new Map())).toBe(false);
      expect(Misc.isPlainObject(new Set())).toBe(false);
    });

    it("should return false for functions", () => {
      expect(
        Misc.isPlainObject(function () {
          return undefined;
        }),
      ).toBe(false);
      expect(Misc.isPlainObject(() => undefined)).toBe(false);
    });
  });
});
