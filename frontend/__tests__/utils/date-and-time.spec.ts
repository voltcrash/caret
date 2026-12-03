import { describe, it, expect, beforeEach, vi } from "vite-plus/test";
import * as DateAndTime from "../../src/ts/utils/date-and-time";

describe("date-and-time", () => {
  const testCases = [
    { locale: "en-US", firstDayOfWeek: 0 },
    { locale: "en", firstDayOfWeek: 0 },
    { locale: "de-DE", firstDayOfWeek: 1 },
    { locale: "en-DE", firstDayOfWeek: 1, firefoxFirstDayOfWeek: 0 },
    { locale: "de-AT", firstDayOfWeek: 1 },
    { locale: "ps-AF", firstDayOfWeek: 6, firefoxFirstDayOfWeek: 0 },
    { locale: "de-unknown", firstDayOfWeek: 1 },
    { locale: "xx-yy", firstDayOfWeek: 1, firefoxFirstDayOfWeek: 0 },
  ];

  describe("getFirstDayOfTheWeek", () => {
    const languageMock = vi.spyOn(window.navigator, "language", "get");
    const localeMock = vi.spyOn(Intl, "Locale");

    beforeEach(() => {
      languageMock.mockClear();
      localeMock.mockClear();
    });

    it("fallback to sunday for missing language", () => {
      languageMock.mockReturnValue(null as any);

      expect(DateAndTime.getFirstDayOfTheWeek()).toEqual(0);
    });

    describe("with weekInfo", () => {
      it("normalizes Sunday and prefers weekInfo when both browser APIs exist", () => {
        languageMock.mockReturnValue("en-US");
        localeMock.mockImplementationOnce(function (this: any) {
          return {
            weekInfo: { firstDay: 7 },
            getWeekInfo: () => ({ firstDay: 1 }),
          };
        });
        expect(DateAndTime.getFirstDayOfTheWeek()).toBe(0);
      });
      it.for(testCases)(`$locale`, ({ locale, firstDayOfWeek }) => {
        languageMock.mockReturnValue(locale);
        localeMock.mockImplementation(function (this: any) {
          return { weekInfo: { firstDay: firstDayOfWeek } };
        });

        expect(DateAndTime.getFirstDayOfTheWeek()).toEqual(firstDayOfWeek);
      });
    });

    describe("with getWeekInfo", () => {
      it("with getWeekInfo on monday", () => {
        languageMock.mockReturnValue("en-US");
        localeMock.mockImplementationOnce(function (this: any) {
          return { getWeekInfo: () => ({ firstDay: 1 }) };
        });

        expect(DateAndTime.getFirstDayOfTheWeek()).toEqual(1);
      });
      it("with getWeekInfo on sunday", () => {
        languageMock.mockReturnValue("en-US");
        localeMock.mockImplementationOnce(function (this: any) {
          return { getWeekInfo: () => ({ firstDay: 7 }) };
        });

        expect(DateAndTime.getFirstDayOfTheWeek()).toEqual(0);
      });
    });

    describe("without weekInfo (firefox)", () => {
      beforeEach(() => {
        localeMock.mockImplementation(function (this: any) {
          return {};
        });
      });

      it.for(testCases)(
        `$locale`,
        ({ locale, firstDayOfWeek, firefoxFirstDayOfWeek }) => {
          languageMock.mockReturnValue(locale);

          expect(DateAndTime.getFirstDayOfTheWeek()).toEqual(
            firefoxFirstDayOfWeek ?? firstDayOfWeek,
          );
        },
      );
    });
  });
});
