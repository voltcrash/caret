import { expect, openCommandline, test } from "../e2e/fixtures";

test.use({ config: {}, serviceWorkers: "block" });

test("accepts typing immediately while JS and Wasm are pending and hands off cleanly", async ({
  page,
}) => {
  const pending = Promise.withResolvers<undefined>();
  let blockedJs = false;
  let blockedWasm = false;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.route("**/assets/page.client-*.js", async (route) => {
    blockedJs = true;
    await pending.promise;
    await route.continue();
  });
  await page.route("**/assets/*.wasm", async (route) => {
    blockedWasm = true;
    await pending.promise;
    await route.continue();
  });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.locator("[data-initial-words] .word").first(),
    ).toBeVisible();
    await expect.poll(() => blockedJs && blockedWasm).toBe(true);

    const previewWords = await page
      .locator("[data-initial-words] .word")
      .allTextContents();
    const firstWord = previewWords[0] ?? "";
    const secondWord = previewWords[1] ?? "";
    expect(firstWord.length).toBeGreaterThan(0);
    expect(secondWord.length).toBeGreaterThan(1);

    const caretBefore = await page
      .locator("[data-initial-caret]")
      .boundingBox();

    // Type first word with a typo + Backspace, advance with space, and start second word
    await page.keyboard.type(firstWord[0] ?? "");
    await page.keyboard.type("!");
    await page.keyboard.press("Backspace");
    await page.keyboard.type(`${firstWord.slice(1)} ${secondWord.slice(0, 2)}`);

    await expect(page.locator("[data-initial-words] .word").nth(0)).toHaveClass(
      /typed/,
    );
    await expect(
      page
        .locator("[data-initial-words] .word")
        .nth(0)
        .locator("letter.correct"),
    ).toHaveCount(firstWord.length);
    await expect(
      page
        .locator("[data-initial-words] .word")
        .nth(1)
        .locator("letter.correct"),
    ).toHaveCount(2);

    await expect
      .poll(
        async () =>
          (await page.locator("[data-initial-caret]").boundingBox())?.x ?? 0,
      )
      .toBeGreaterThan(caretBefore?.x ?? 0);

    // Release JS and Wasm; real engine must take over with all keystrokes preserved.
    pending.resolve(undefined);

    await expect(page.locator("[data-initial-typing]")).toHaveCount(0);
    await expect(page.locator("#words .word").first()).toBeVisible();
    await expect(page.locator("#words .word").nth(0)).toHaveClass(/typed/);
    await expect(
      page.locator("#words .word").nth(0).locator("letter.correct"),
    ).toHaveCount(firstWord.length);
    await expect(
      page.locator("#words .word").nth(1).locator("letter.correct"),
    ).toHaveCount(2);
    await expect(page.locator("#wordsInput")).toBeFocused();

    // Continue typing seamlessly into the live engine.
    await page.keyboard.type(secondWord.slice(2));
    await expect(
      page.locator("#words .word").nth(1).locator("letter.correct"),
    ).toHaveCount(secondWord.length);
    expect(errors).toEqual([]);
  } finally {
    pending.resolve(undefined);
  }
});

test("delayed handoff past 1.5s advances elapsed ticks without slow-timer failure", async ({
  page,
}) => {
  const pending = Promise.withResolvers<undefined>();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.route("**/assets/*.wasm", async (route) => {
    await pending.promise;
    await route.continue();
  });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const firstWord =
      (await page
        .locator("[data-initial-words] .word")
        .first()
        .textContent()) ?? "";
    await page.keyboard.type(firstWord.slice(0, 2));
    await expect(
      page.locator("[data-initial-words] letter.correct"),
    ).toHaveCount(2);

    // Wait past the 125ms/500ms render-drift threshold before letting Wasm arrive.
    await page.waitForTimeout(1600);
    pending.resolve(undefined);

    await expect(page.locator("#words .word").first()).toBeVisible();
    await expect(
      page.locator("#words .word").first().locator("letter.correct"),
    ).toHaveCount(2);
    await expect(page.locator("#result")).not.toBeVisible();
    await expect(page.getByText(/bad performance/i)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    pending.resolve(undefined);
  }
});

test("skips pre-hydration capture when saved config alters typing rules", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "config",
      JSON.stringify({ mode: "time", time: 30, stopOnError: "letter" }),
    );
  });
  const pending = Promise.withResolvers<undefined>();
  await page.route("**/assets/*.wasm", async (route) => {
    await pending.promise;
    await route.continue();
  });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.locator("[data-initial-words] .word").first(),
    ).toBeVisible();
    await page.keyboard.type("abc");
    await expect(
      page.locator("[data-initial-words] letter.correct"),
    ).toHaveCount(0);
    pending.resolve(undefined);
    await expect(page.locator("#words .word").first()).toBeVisible();
    await expect(page.locator("#words letter.correct")).toHaveCount(0);
    await expect(page.locator("#words letter.incorrect")).toHaveCount(0);
  } finally {
    pending.resolve(undefined);
  }
});

test("first visit lets users type immediately while cookie consent hides and becomes inert", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.removeItem("acceptedCookies"));
  await page.goto("/");
  await expect(page.locator("#words .word").first()).toBeVisible();
  const dialog = page.locator("#CookiesModal");
  await expect(dialog).toBeVisible();
  // Let entrance animation finish so inline opacity: 1 is committed on the dialog.
  await dialog.evaluate(async (element) => {
    await Promise.allSettled(
      element
        .getAnimations({ subtree: true })
        .map(async (animation) => await animation.finished),
    );
  });
  await expect(page.locator("#wordsInput")).toBeFocused();
  const firstWord =
    (await page.locator("#words .word").first().textContent()) ?? "";
  expect(firstWord.length).toBeGreaterThan(0);
  await page.keyboard.type(firstWord[0] ?? "");
  await expect(page.locator("#words letter.correct")).toHaveCount(1);

  const layer = page.locator('[data-ui-element="cookiesPromptLayer"]');
  await expect(layer).toHaveCSS("opacity", "0");
  await expect(layer).toHaveAttribute("inert", "");
  const focusedInsideConsent = await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>(
      "#CookiesModal button",
    );
    button?.focus();
    return document.activeElement === button;
  });
  expect(focusedInsideConsent).toBe(false);
});

test("late cookie consent does not close or hold an open command palette", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.removeItem("acceptedCookies"));
  const pending = Promise.withResolvers<undefined>();
  let blocked = false;
  await page.route("**/assets/CookiesModal-*.js", async (route) => {
    blocked = true;
    await pending.promise;
    await route.continue();
  });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#words .word").first()).toBeVisible();
    await expect.poll(() => blocked).toBe(true);

    await openCommandline(page);
    const commandLine = page.locator("#commandLine");

    pending.resolve(undefined);
    await expect(page.locator("#CookiesModal")).toBeVisible();
    await expect(commandLine).toBeVisible();
    await expect(commandLine.locator("input")).toBeFocused();
  } finally {
    pending.resolve(undefined);
  }
});

test.describe("short touch viewport cookie consent", () => {
  test.use({
    viewport: { width: 390, height: 600 },
    isMobile: true,
    hasTouch: true,
  });

  test("keeps the word tap target uncovered so touch users can focus and type", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.removeItem("acceptedCookies"));
    await page.goto("/");
    const word = page.locator("#words .word").first();
    await expect(word).toBeVisible();
    const consentCard = page.locator("#CookiesModal .modal");
    await expect(consentCard).toBeVisible();

    const wordsBox = await page.locator("#wordsWrapper").boundingBox();
    const cardBox = await consentCard.boundingBox();
    expect(wordsBox).not.toBeNull();
    expect(cardBox).not.toBeNull();
    expect(cardBox?.y ?? 0).toBeGreaterThanOrEqual(
      (wordsBox?.y ?? 0) + (wordsBox?.height ?? 0) - 1,
    );

    const first = (await word.textContent())?.[0] ?? "";
    expect(first.length).toBe(1);
    await word.tap();
    await expect(page.locator("#wordsInput")).toBeFocused();
    // The touch keyboard can shrink the viewport before the first keystroke.
    const layer = page.locator('[data-ui-element="cookiesPromptLayer"]');
    await expect(layer).toHaveAttribute("inert", "");
    await expect(layer).toHaveCSS("opacity", "0");
    await page.keyboard.insertText(first);
    await expect(word.locator("letter.correct")).toHaveCount(1);
  });
});
