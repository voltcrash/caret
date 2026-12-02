import { getDefaultConfig } from "@caret/web-shared/config/default-config";
import {
  initialTypingCookie,
  previewSettings,
} from "../src/ts/config/typing-preview";
import { expect, test } from "../e2e/fixtures";
import { fulfillOperation, rpcPath } from "./rpc-fixtures";

test.use({ config: {}, serviceWorkers: "block" });

for (const saved of [false, true]) {
  test(`paints styled words before external CSS or modules load (saved theme: ${saved})`, async ({
    page,
  }) => {
    if (saved) {
      await page.addInitScript(() => {
        localStorage.setItem(
          "themeColors",
          JSON.stringify({ "bg-color": "#123456" }),
        );
      });
    }
    await page.route(/\.(?:css|js)$/, async (route) => await route.abort());
    await page.goto("/");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      saved ? "rgb(18, 52, 86)" : "rgb(11, 13, 28)",
    );
    await expect(page.locator("#nocss")).toBeHidden();
    await expect(
      page.locator("[data-initial-words] .word").first(),
    ).toBeVisible();
  });
}

test("first visit keeps its first painted words when the engine becomes ready", async ({
  page,
}, info) => {
  const stylesheets: string[] = [];
  page.on("request", (request) => {
    if (
      request.resourceType() === "stylesheet" &&
      new URL(request.url()).pathname.startsWith("/assets/")
    ) {
      stylesheets.push(request.url());
    }
  });
  const pending = Promise.withResolvers<undefined>();
  let blocked = false;
  await page.route("**/assets/*.wasm", async (route) => {
    blocked = true;
    await pending.promise;
    await route.continue();
  });
  try {
    const response = await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect.poll(() => blocked).toBe(true);
    const html = await response?.text();
    expect(html).toContain("data-initial-words");
    expect(html).not.toContain("Preparing typing test");
    const initial = await page
      .locator("[data-initial-words] .word")
      .allTextContents();
    expect(initial.length).toBeGreaterThan(20);
    const initialConfig = page.locator('[data-ui-element="initialTestConfig"]');
    await expect(initialConfig).toBeVisible();
    await expect(
      initialConfig.getByRole("button", { name: "Custom test duration" }),
    ).toBeVisible();
    await expect(
      page.locator("[data-initial-words] .word").first(),
    ).toBeVisible();
    const initialBox = await page
      .locator("[data-initial-words] .word")
      .first()
      .boundingBox();
    await page.screenshot({
      path: info.outputPath("first-paint-before-wasm.png"),
    });
    pending.resolve(undefined);
    await expect(page.locator("#words .word").first()).toBeVisible();
    const testConfig = page.locator('[data-ui-element="testConfig"]');
    await expect(
      testConfig.getByRole("button", { name: "Custom test duration" }),
    ).toBeVisible();
    const actualBox = await page.locator("#words .word").first().boundingBox();
    expect(actualBox?.y).toBeCloseTo(initialBox?.y ?? 0, 0);
    expect(actualBox?.height).toBeCloseTo(initialBox?.height ?? 0, 0);
    const actual = await page.locator("#words .word").allTextContents();
    expect(actual.length).toBeGreaterThan(20);
    expect(actual.slice(0, initial.length)).toEqual(initial);
    const first = actual[0]?.[0];
    if (first === undefined) throw new Error("Missing word");
    await page.locator("#words .word").first().click();
    await page.keyboard.type(first);
    await expect(page.locator("#words letter.correct")).toHaveCount(1);
    expect(stylesheets).toEqual([]);
    await page.screenshot({ path: info.outputPath("first-paint-ready.png") });
  } finally {
    pending.resolve(undefined);
  }
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(`signed-in visit (${reducedMotion})`, () => {
    test.use({
      authenticated: true,
      startSession: "browser-typing",
      config: { mode: "time", time: 15 },
      reducedMotion,
    });

    test("keeps duration controls visible when account settings retain Time mode", async ({
      page,
    }) => {
      const remote = Promise.withResolvers<undefined>();
      await page.route(`**${rpcPath("configsGet")}*`, async (route) => {
        await remote.promise;
        await fulfillOperation(route, { mode: "time", time: 60 });
      });
      try {
        await page.goto("/");
        const config = page.locator('[data-ui-element="testConfig"]');
        const duration = config.getByRole("button", {
          name: "Custom test duration",
        });
        await expect(duration).toBeVisible();

        remote.resolve(undefined);
        await expect
          .poll(
            async () =>
              await page.evaluate(() => {
                const saved = JSON.parse(
                  localStorage.getItem("config") ?? "{}",
                ) as {
                  time?: number;
                };
                return saved.time;
              }),
          )
          .toBe(60);
        await config.evaluate(async (element) => {
          await Promise.allSettled(
            element
              .getAnimations({ subtree: true })
              .map(async (animation) => await animation.finished),
          );
        });
        await expect(duration).toBeVisible();
        await expect(
          config.getByRole("button", { name: "60", exact: true }),
        ).toBeEnabled();
      } finally {
        remote.resolve(undefined);
      }
    });
  });
}

test.describe("returning visit", () => {
  test.use({
    viewport: { width: 1600, height: 1000 },
    config: {
      mode: "words",
      words: 25,
      fontSize: 3,
      punctuation: true,
      maxLineWidth: 40,
      keymapMode: "react",
      keymapLegendStyle: "blank",
      keymapKeys: "minimal",
      keymapSize: 1,
    },
  });
  test("reload paints a different paragraph and keeps it when JavaScript starts", async ({
    page,
  }, info) => {
    await page.goto("/");
    await expect(page.locator("#words .word").first()).toBeVisible();
    const words = await page.locator("#words .word").allTextContents();
    await expect(page.locator('[data-ui-element="keymap"]')).toBeVisible();
    await expect
      .poll(async () =>
        (await page.context().cookies()).some(
          (cookie) => cookie.name === "caret_typing_preview",
        ),
      )
      .toBe(true);
    const previewCookie = (await page.context().cookies()).find(
      (cookie) => cookie.name === initialTypingCookie,
    );
    const next = JSON.parse(
      decodeURIComponent(previewCookie?.value ?? "{}"),
    ) as {
      words: string[];
    };
    const nextWords = next.words.map((word) =>
      word.endsWith(" ") ? word.slice(0, -1) : word,
    );
    expect(next).toMatchObject({
      settings: { keymapMode: "react", maxLineWidth: 40 },
    });
    expect(nextWords).not.toEqual(words);
    const pending = Promise.withResolvers<undefined>();
    await page.route("**/assets/*.js", async (route) => {
      await pending.promise;
      await route.continue();
    });
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(
        page.locator("[data-initial-words] .word").first(),
      ).toBeVisible();
      await expect(page.locator("[data-initial-words] .word")).toHaveText(
        nextWords,
      );
      await expect(
        page.locator('[data-ui-element="initialTestConfig"]'),
      ).toBeVisible();
      await expect(page.getByText("Preparing typing test…")).toHaveCount(0);
      await expect(page.locator("[data-initial-keymap]")).toBeVisible();
      const beforeWords = await page
        .locator("[data-initial-words] .word")
        .first()
        .boundingBox();
      const beforeKeyboard = await page
        .locator("[data-initial-keymap]")
        .boundingBox();
      await page.screenshot({
        path: info.outputPath("returning-before-js.png"),
      });
      pending.resolve(undefined);
      await expect(page.locator("#words .word").first()).toBeVisible();
      await expect(page.locator("#words .word")).toHaveCount(words.length);
      await expect(page.locator("#words .word")).toHaveText(nextWords);
      const afterWords = await page
        .locator("#words .word")
        .first()
        .boundingBox();
      for (const key of ["x", "y", "height"] as const) {
        expect(afterWords?.[key]).toBeCloseTo(beforeWords?.[key] ?? 0, 0);
      }
      const afterKeyboard = await page
        .locator('[data-ui-element="keymap"]')
        .boundingBox();
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(afterKeyboard?.[key]).toBeCloseTo(beforeKeyboard?.[key] ?? 0, 0);
      }
      await page.screenshot({ path: info.outputPath("returning-ready.png") });
    } finally {
      pending.resolve(undefined);
    }
  });

  test("legacy previews retain preferences without painting a previously played paragraph", async ({
    page,
    context,
    baseURL,
  }) => {
    await page.goto("/");
    await expect(page.locator("#words .word")).toHaveCount(25);
    const cached = (await context.cookies()).find(
      (cookie) => cookie.name === initialTypingCookie,
    );
    const previous = JSON.parse(
      decodeURIComponent(cached?.value ?? "{}"),
    ) as Record<string, unknown>;
    await context.addCookies([
      {
        name: initialTypingCookie,
        value: encodeURIComponent(
          JSON.stringify({
            ...previous,
            version: 1,
            words: ["already-played"],
          }),
        ),
        url: baseURL ?? "",
      },
    ]);
    const pending = Promise.withResolvers<undefined>();
    await page.route("**/assets/*.js", async (route) => {
      await pending.promise;
      await route.continue();
    });
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(
        page.locator('[data-ui-element="initialTestConfig"]'),
      ).toBeVisible();
      await expect(page.locator("[data-initial-words] .word")).toHaveCount(0);
      await expect(page.locator("[data-initial-keymap]")).toBeVisible();
      pending.resolve(undefined);
      await expect(page.locator("#words .word")).toHaveCount(25);
      await expect(page.locator("#words .word").first()).toBeVisible();
      await expect(
        page.getByText("already-played", { exact: true }),
      ).toHaveCount(0);
    } finally {
      pending.resolve(undefined);
    }
  });
});

test("client navigation rejects a preview from an obsolete engine build", async ({
  page,
}) => {
  const pending = Promise.withResolvers<undefined>();
  let blocked = false;
  let documents = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents++;
    }
  });
  await page.route("**/assets/*.wasm", async (route) => {
    blocked = true;
    await pending.promise;
    await route.continue();
  });
  try {
    await page.goto("/profile/fixture-profile", {
      waitUntil: "domcontentloaded",
    });
    await expect.poll(() => blocked).toBe(true);
    await expect(page.locator('[data-ui-element="logoText"]')).toBeVisible();
    const value = encodeURIComponent(
      JSON.stringify({
        version: 1,
        seed: 1,
        key: "a".repeat(64),
        engineHash: "0".repeat(64),
        words: ["obsolete-preview"],
        settings: previewSettings(getDefaultConfig()),
      }),
    );
    await page.evaluate(
      ({ name, value }) => {
        document.cookie = `${name}=${value}; Path=/; SameSite=Lax`;
      },
      { name: initialTypingCookie, value },
    );
    await page.getByRole("link", { name: "Caret Home", exact: true }).click();
    await expect(page.locator("[data-initial-typing]")).toBeVisible();
    await expect(page.locator("[data-initial-words] .word")).toHaveCount(0);
    await expect(
      page.getByText("obsolete-preview", { exact: true }),
    ).toHaveCount(0);
    expect(documents).toBe(1);
    pending.resolve(undefined);
    await expect(page.locator("#words .word").first()).toBeVisible();
  } finally {
    pending.resolve(undefined);
  }
});
