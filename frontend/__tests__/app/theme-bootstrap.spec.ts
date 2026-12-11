import { afterEach, expect, it } from "vite-plus/test";

import {
  appearanceBootstrap,
  themeBootstrap,
} from "../../src/app/theme-bootstrap";

afterEach(() => {
  document.getElementById("themeBootstrap")?.remove();
  localStorage.removeItem("themeColors");
  localStorage.removeItem("config");
  localStorage.removeItem("startupAccount");
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset["startupAccount"];
});

function run(source = themeBootstrap): void {
  const script = document.createElement("script");
  script.textContent = source;
  document.head.appendChild(script);
  script.remove();
}

it("paints only saved theme colors without touching application state", () => {
  localStorage.setItem(
    "themeColors",
    JSON.stringify({
      "bg-color": "#112233",
      "text-color": "rgb(1, 2, 3)",
      font: "evil",
      "main-color": "</style><script>alert(1)</script>",
    }),
  );
  run();
  expect(document.getElementById("themeBootstrap")?.textContent).toBe(
    ":root:root{--bg-color:#112233;--text-color:rgb(1, 2, 3);}",
  );
});

it.each(["{", "null", "42"])(
  "ignores malformed stored palettes (%s)",
  (value) => {
    localStorage.setItem("themeColors", value);
    expect(() => {
      run();
    }).not.toThrow();
    expect(document.getElementById("themeBootstrap")).toBeNull();
  },
);

it("leaves first visits on the stylesheet's azure default", () => {
  run();
  expect(document.getElementById("themeBootstrap")).toBeNull();
});

it("applies saved typography without waiting for browser modules", () => {
  localStorage.setItem(
    "config",
    JSON.stringify({
      fontSize: 3,
      fontFamily: "Lexend_Deca",
      showKeyTips: true,
    }),
  );
  run(appearanceBootstrap);
  const style = document.documentElement.style;
  expect(style.getPropertyValue("--startup-font-size")).toBe("3rem");
  expect(style.getPropertyValue("--font")).toContain('"Lexend Deca"');
  expect(style.getPropertyValue("--startup-keytips-display")).toBe("flex");
  // Lexend's shell preload is desktop-only, so a Lexend typing font preloads itself.
  const preload = document.head.querySelector<HTMLLinkElement>(
    'link[rel="preload"][href="/webfonts/LexendDeca-Regular.woff2"]',
  );
  expect(preload?.media).toBe("");
  preload?.remove();
});

it("ignores invalid or CSS-bearing appearance preferences", () => {
  localStorage.setItem(
    "config",
    JSON.stringify({ fontSize: -10, fontFamily: 'bad";color:red;' }),
  );
  run(appearanceBootstrap);
  expect(document.documentElement.style.cssText).toBe("");
});

it.each([
  [{ theme: "rust" }, '"rust"'],
  [{ theme: "serika_dark" }, '"serika dark"'],
  [{ theme: "rust", customTheme: true }, '"custom"'],
  [{ theme: 'bad";color:red;' }, ""],
])("paints a safe saved theme label (%j)", (config, expected) => {
  localStorage.setItem("config", JSON.stringify(config));
  run(appearanceBootstrap);
  expect(
    document.documentElement.style.getPropertyValue("--startup-theme-name"),
  ).toBe(expected);
});

it("paints cached account identity before first paint even without saved config", () => {
  localStorage.setItem(
    "startupAccount",
    JSON.stringify({ name: "caret_user", level: 12 }),
  );
  run(appearanceBootstrap);
  const root = document.documentElement;
  expect(root.dataset["startupAccount"]).toBe("1");
  expect(root.style.getPropertyValue("--startup-account-name")).toBe(
    '"caret_user"',
  );
  expect(root.style.getPropertyValue("--startup-account-level")).toBe('"12"');
});

it.each([
  { name: 'bad";color:red', level: 1 },
  { name: "", level: 1 },
  { name: "ok", level: -1 },
  { name: "ok", level: 1.5 },
])("ignores invalid startupAccount payloads (%j)", (payload) => {
  localStorage.setItem("startupAccount", JSON.stringify(payload));
  run(appearanceBootstrap);
  const root = document.documentElement;
  expect(root.dataset["startupAccount"]).toBeUndefined();
  expect(root.style.getPropertyValue("--startup-account-name")).toBe("");
});
