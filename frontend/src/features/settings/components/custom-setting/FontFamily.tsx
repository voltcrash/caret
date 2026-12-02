import { ConfigSchema } from "@caret/schemas/configs";
import { FontNameSchema } from "@caret/schemas/fonts";
import { MetaProvider, Style } from "@solidjs/meta";
import {
  createEffect,
  createResource,
  createSignal,
  For,
  JSXElement,
  onCleanup,
  Show,
} from "solid-js";
import { z } from "zod";

import { Button } from "#shared/components/common/Button.tsx";
import { Fa } from "#shared/components/common/Fa.tsx";
import { Separator } from "#shared/components/common/Separator.tsx";
import {
  configMetadata,
  getOptionSearchKeywords,
} from "#shared/config/metadata.tsx";
import { setConfig } from "#shared/config/setters.ts";
import { getConfig } from "#shared/config/store.ts";
import { Fonts } from "#shared/constants/fonts.ts";
import { showNoticeNotification } from "#shared/states/notifications.ts";
import { getPageScroller } from "#shared/states/page-layout.ts";
import { showSimpleModal } from "#shared/states/simple-modal.ts";
import { applyFontFamily } from "#shared/ui.ts";
import FileStorage from "#shared/utils/file-storage.ts";
import { normalizeName } from "#shared/utils/strings.ts";
import { getOptions } from "#shared/utils/zod.ts";

import { SearchableSetting } from "../SearchableSetting";
import { SettingsSearchMatch } from "../SettingsSearchMatch";

const previewFontFaces = Object.entries(Fonts)
  .filter(([, font]) => !font.systemFont)
  .map(
    ([name, font]) =>
      `@font-face{font-family:${JSON.stringify(`${name.replaceAll("_", " ")} Preview`)};font-style:normal;font-weight:${font.weight ?? 400};font-display:swap;src:url("/webfonts/${font.fileName}") format("woff2");}`,
  )
  .join("\n");

export function FontFamily(): JSXElement {
  const [hasLocalFont, { refetch }] = createResource(async () =>
    FileStorage.hasFile("LocalFontFamilyFile"),
  );

  const resetFont = async (): Promise<void> => {
    await FileStorage.deleteFile("LocalFontFamilyFile");
    await applyFontFamily();
    await refetch();
  };

  // Each preview face downloads its font once rendered text uses it; register
  // them only as the preview grid approaches the viewport.
  const [previewsNear, setPreviewsNear] = createSignal(false);
  // The grid remounts when a local font is removed; observe each instance.
  const grids = new Set<HTMLDivElement>();
  const [gridsVersion, bumpGrids] = createSignal(0);
  const observePreviewGrid = (grid: HTMLDivElement): void => {
    grids.add(grid);
    bumpGrids((version) => version + 1);
    // Runs under the grid's owning branch: release it when it unmounts.
    onCleanup(() => {
      grids.delete(grid);
      bumpGrids((version) => version + 1);
    });
  };
  createEffect(() => {
    gridsVersion();
    if (previewsNear() || grids.size === 0) return;
    if (typeof IntersectionObserver !== "function") {
      setPreviewsNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPreviewsNear(true);
        }
      },
      // The page scroller clips the grid; margins apply to the root.
      // Re-runs (new observer) when the scroller publishes later.
      { root: getPageScroller() ?? null, rootMargin: "400px" },
    );
    for (const grid of grids) observer.observe(grid);
    onCleanup(() => observer.disconnect());
  });

  const fontOptions = getOptions(ConfigSchema.shape.fontFamily);
  const isCustomFont = () =>
    fontOptions !== undefined && !fontOptions.includes(getConfig.fontFamily);

  const readFileAsDataURL = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  return (
    <>
      <Show when={previewsNear()}>
        <MetaProvider>
          <Style>{previewFontFaces}</Style>
        </MetaProvider>
      </Show>
      <SearchableSetting
        key="fontFamily"
        hasCustomChanges={hasLocalFont() === true}
        onReset={resetFont}
        title={configMetadata.fontFamily.displayString ?? "font family"}
        fa={configMetadata.fontFamily.fa}
        extraSearchKeywords={getOptionSearchKeywords("fontFamily")}
        description={
          <>
            {configMetadata.fontFamily.description}
            <br />
            <div class="mt-2 text-em-xs">
              Note: Local fonts are not sent to the server and will not persist
              across devices.
            </div>
          </>
        }
        inputs={
          <div class="grid gap-2 self-end">
            <Show
              when={!hasLocalFont()}
              fallback={
                <Button
                  fa={{ icon: "fa-trash" }}
                  text="remove local font"
                  onClick={() => {
                    void FileStorage.deleteFile("LocalFontFamilyFile").then(
                      () => {
                        void applyFontFamily();
                        void refetch();
                      },
                    );
                  }}
                />
              }
            >
              <>
                <input
                  type="file"
                  id="customFontUploadSolid"
                  accept="font/woff,font/woff2,font/ttf,font/otf"
                  class="hidden"
                  onChange={async (e) => {
                    const fileInput = e.target;
                    const file = fileInput.files?.[0];

                    if (!file) {
                      return;
                    }

                    // check type
                    if (
                      !/font\/(woff|woff2|ttf|otf)/.exec(file.type) &&
                      !/\.(woff|woff2|ttf|otf)$/i.exec(file.name)
                    ) {
                      showNoticeNotification(
                        "Unsupported font format, must be woff, woff2, ttf or otf.",
                      );
                      fileInput.value = "";
                      return;
                    }

                    const dataUrl = await readFileAsDataURL(file);
                    await FileStorage.storeFile("LocalFontFamilyFile", dataUrl);

                    await applyFontFamily();
                    void refetch();

                    fileInput.value = "";
                  }}
                />
                {/* i cant figure out how to trigger the file input with a Button component */}
                <label
                  for="customFontUploadSolid"
                  class="inline-flex w-full cursor-pointer items-center justify-center gap-[0.5em] rounded border-0 bg-sub-alt p-[0.5em] text-text transition-[color,background,opacity] duration-125 hover:bg-text hover:text-bg"
                >
                  <Fa icon="fa-file-import" />
                  use local font
                </label>
                <Separator text="or" />
              </>
            </Show>
          </div>
        }
        fullWidthInputs={
          <Show when={!hasLocalFont()}>
            <div
              ref={observePreviewGrid}
              class="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))]"
            >
              <For each={getOptions(ConfigSchema.shape.fontFamily)?.sort()}>
                {(option) => {
                  const optionsMeta = configMetadata.fontFamily.optionsMetadata;
                  const match = optionsMeta?.[option];
                  const displayString =
                    match?.displayString ?? option.replace(/_/g, " ");

                  const fontFamily = () => {
                    if (option === "Comic_Sans_MS") {
                      return "Comic Sans MS";
                    }

                    return `${option.replace(/_/g, " ")} Preview`;
                  };

                  return (
                    <div
                      style={{
                        "font-family": fontFamily(),
                      }}
                    >
                      <Button
                        class="w-full"
                        active={getConfig.fontFamily === option}
                        onClick={() => {
                          if (getConfig.fontFamily === option) return;
                          setConfig("fontFamily", option);
                        }}
                      >
                        <SettingsSearchMatch text={displayString} />
                      </Button>
                    </div>
                  );
                }}
              </For>
              <Button
                class="w-full"
                text={
                  isCustomFont()
                    ? `custom (${getConfig.fontFamily.replace(/_/g, " ")})`
                    : "custom"
                }
                active={isCustomFont()}
                onClick={() => {
                  showSimpleModal({
                    title: "Custom font",
                    text: "Make sure you have the font installed on your computer before applying",
                    buttonText: "apply",
                    schema: z.object({
                      fontName: FontNameSchema,
                    }),
                    inputs: {
                      fontName: {
                        type: "text",
                        placeholder: "font name",
                        preprocess: normalizeName,
                      },
                    },
                    execFn: async ({ fontName }) => {
                      setConfig("fontFamily", fontName);
                      return {
                        status: "success",
                        message: "Font applied",
                      };
                    },
                  });
                }}
              />
            </div>
          </Show>
        }
      />
    </>
  );
}
