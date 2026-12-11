import { afterEach, expect, it } from "vite-plus/test";

import {
  clearStartupAccount,
  readStartupAccount,
  saveStartupAccount,
} from "../../src/app/startup-account";

afterEach(() => {
  clearStartupAccount();
});

it("saves, reads, and clears cached account display info", () => {
  saveStartupAccount({ name: "e2e_user", level: 7 });
  expect(readStartupAccount()).toEqual({ name: "e2e_user", level: 7 });
  expect(document.documentElement.dataset["startupAccount"]).toBe("1");

  clearStartupAccount();
  expect(readStartupAccount()).toBeUndefined();
  expect(document.documentElement.dataset["startupAccount"]).toBeUndefined();
  expect(
    document.documentElement.style.getPropertyValue("--startup-account-name"),
  ).toBe("");
});

it("rejects unsafe or malformed startup account values", () => {
  saveStartupAccount({ name: 'bad"name', level: 2 });
  expect(readStartupAccount()).toBeUndefined();

  localStorage.setItem(
    "startupAccount",
    JSON.stringify({ name: "valid", level: -3 }),
  );
  expect(readStartupAccount()).toBeUndefined();
});
