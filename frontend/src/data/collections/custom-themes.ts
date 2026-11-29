import { operation } from "../operations";
import { CustomTheme } from "@caret/schemas/users";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import {
  createCollection,
  createOptimisticAction,
  useLiveQuery,
} from "@tanstack/solid-db";
import { getQueryClient } from "../queries";
import { defineCollection } from "./utils/scope";
import { baseKey } from "../queries/keys";
import { applyIdWorkaround, tempId } from "./utils/misc";
import { createCollectionReader } from "./utils/reader";
import { isAuthenticated } from "../../ts/states/core";
import { bindCustomThemesReader } from "../../ts/states/custom-themes";

type CustomThemeItem = CustomTheme;

const queryKeys = {
  root: () => [...baseKey("customThemes", { isUserSpecific: true })],
};

export function useCustomThemesLiveQuery() {
  return useLiveQuery((q) => {
    if (!isAuthenticated()) return undefined;
    return q
      .from({ customTheme: customThemesCollection() })
      .orderBy(({ customTheme }) => customTheme.name, "asc");
  });
}

const customThemesCollection = defineCollection(import.meta.hot, () =>
  createCollection(
    queryCollectionOptions({
      staleTime: Infinity,
      startSync: true,
      queryKey: queryKeys.root(),
      queryClient: getQueryClient(),
      enabled: isAuthenticated,
      getKey: (it) => it._id,
      queryFn: async () => {
        const response = await operation("users.getCustomThemes");

        if (!response.ok) {
          throw new Error(`Error fetching custom themes: ${response.message}`);
        }
        return response.data.map(applyIdWorkaround);
      },
    }),
  ),
);

const customThemesReader = createCollectionReader(customThemesCollection);

type ActionType = {
  addCustomTheme: {
    name: string;
    colors: CustomTheme["colors"];
  };
  editCustomTheme: {
    themeId: string;
    name: string;
    colors: CustomTheme["colors"];
  };
  deleteCustomTheme: {
    themeId: string;
  };
};

const actions = {
  addCustomTheme: createOptimisticAction<ActionType["addCustomTheme"]>({
    onMutate: ({ name, colors }) => {
      customThemesCollection().insert({
        _id: tempId(),
        name,
        colors,
      });
    },
    mutationFn: async ({ name, colors }) => {
      const response = await operation("users.addCustomTheme", {
        body: { name, colors },
      });
      if (!response.ok) {
        throw new Error(`Failed to add custom theme: ${response.message}`);
      }

      if (response.data === null) {
        throw new Error("Failed to add custom theme: No data returned");
      }

      await customThemesCollection().utils.writeInsert({
        _id: response.data._id,
        name,
        colors,
      });
    },
  }),
  editCustomTheme: createOptimisticAction<ActionType["editCustomTheme"]>({
    onMutate: ({ themeId, name, colors }) => {
      customThemesCollection().update(themeId, (theme) => {
        theme.name = name;
        theme.colors = colors;
      });
    },
    mutationFn: async ({ themeId, name, colors }) => {
      const response = await operation("users.editCustomTheme", {
        body: { themeId, theme: { name, colors } },
      });
      if (!response.ok) {
        throw new Error(`Failed to edit custom theme: ${response.message}`);
      }

      await customThemesCollection().utils.writeUpdate({
        _id: themeId,
        name,
        colors,
      });
    },
  }),
  deleteCustomTheme: createOptimisticAction<ActionType["deleteCustomTheme"]>({
    onMutate: ({ themeId }) => {
      customThemesCollection().delete(themeId);
    },
    mutationFn: async ({ themeId }) => {
      const response = await operation("users.deleteCustomTheme", {
        body: { themeId },
      });
      if (!response.ok) {
        throw new Error(`Failed to delete custom theme: ${response.message}`);
      }
      await customThemesCollection().utils.writeDelete(themeId);
    },
  }),
};

// --- Public API ---

/** Reactive. Sorted by name. */
export function getCustomThemes(): CustomThemeItem[] {
  return customThemesReader
    .values()
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Reactive. */
export function getCustomTheme(id: string): CustomThemeItem | undefined {
  return customThemesReader.get(id);
}

/** Account loading starts this sync eagerly; themes apply before first use. */
export function startCustomThemesSync(): void {
  bindCustomThemesReader(getCustomThemes);
  customThemesCollection();
}

export async function addCustomTheme(
  params: ActionType["addCustomTheme"],
): Promise<void> {
  const transaction = actions.addCustomTheme(params);
  await transaction.when("settled");
}

export async function editCustomTheme(
  params: ActionType["editCustomTheme"],
): Promise<void> {
  const transaction = actions.editCustomTheme(params);
  await transaction.when("settled");
}

export async function deleteCustomTheme(
  params: ActionType["deleteCustomTheme"],
): Promise<void> {
  const transaction = actions.deleteCustomTheme(params);
  await transaction.when("settled");
}
