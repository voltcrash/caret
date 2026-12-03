import { operation } from "../operations";
import { captureAccount } from "#app/account-scope.ts";
import { Preset } from "@caret/schemas/presets";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import {
  createCollection,
  createOptimisticAction,
  useLiveQuery,
} from "@tanstack/solid-db";
import { getQueryClient } from "../queries";
import { defineCollection } from "./utils/scope";
import { baseKey } from "../queries/keys";
import { ConfigGroupName } from "@caret/schemas/configs";
import { applyIdWorkaround, recoverCollection, tempId } from "./utils/misc";
import { createCollectionReader } from "./utils/reader";
import { isAuthenticated } from "../../ts/states/core";
import { replaceUnderscoresWithSpaces } from "../../ts/utils/strings";

export type PresetItem = Preset;

const queryKeys = {
  root: () => [...baseKey("presets", { isUserSpecific: true })],
};

export function usePresetsLiveQuery() {
  return useLiveQuery((q) => {
    if (!isAuthenticated()) return undefined;
    return q
      .from({ preset: presetsCollection() })
      .orderBy(({ preset }) => preset.name, "asc");
  });
}

const presetsCollection = defineCollection(import.meta.hot, () =>
  createCollection(
    queryCollectionOptions({
      staleTime: Infinity,
      queryKey: queryKeys.root(),
      queryClient: getQueryClient(),
      enabled: isAuthenticated,
      getKey: (it) => it._id,
      queryFn: async () => {
        const response = await operation("presets.get");

        if (!response.ok) {
          throw new Error(`Error fetching presets:${response.message}`);
        }

        return response.data
          .map((it) => ({
            ...it,
            name: replaceUnderscoresWithSpaces(it.name),
          }))
          .map(applyIdWorkaround);
      },
    }),
  ),
);

const presetsReader = createCollectionReader(presetsCollection);

type ActionType = {
  addPreset: {
    name: string;
    config: Preset["config"];
    settingGroups: ConfigGroupName[] | undefined;
  };
  editPreset: {
    presetId: string;
    name: string;
    config?: Preset["config"];
    settingGroups?: ConfigGroupName[] | null;
  };
  deletePreset: {
    presetId: string;
  };
};

const actions = {
  addPreset: createOptimisticAction<ActionType["addPreset"]>({
    onMutate: ({ name, config, settingGroups }) => {
      presetsCollection().insert({
        _id: tempId(),
        name: name.replace(/_/g, " "),
        config,
        settingGroups,
      });
    },
    mutationFn: async ({ name, config, settingGroups }) => {
      const response = await operation("presets.add", {
        body: {
          name: name.replace(/ /g, "_"),
          config,
          ...(settingGroups !== undefined && { settingGroups }),
        },
      });
      if (!response.ok) {
        throw new Error(`Failed to add preset: ${response.message}`);
      }

      const newPreset = {
        _id: response.data.presetId,
        name: name.replace(/_/g, " "),
        config,
        settingGroups,
      };

      await presetsCollection().utils.writeInsert(newPreset);
    },
  }),
  editPreset: createOptimisticAction<ActionType["editPreset"]>({
    onMutate: ({ presetId, name, config, settingGroups }) => {
      presetsCollection().update(presetId, (preset) => {
        preset.name = name.replace(/_/g, " ");

        if (config !== undefined) {
          preset.config = config;
        }
        if (settingGroups !== undefined) {
          preset.settingGroups = settingGroups;
        }
      });
    },
    mutationFn: async ({ presetId, name, config, settingGroups }) => {
      const existing = presetsCollection().get(presetId);

      if (existing === undefined) {
        throw new Error("Preset not found");
      }

      const response = await operation("presets.save", {
        body: {
          _id: presetId,
          name: name.replace(/ /g, "_"),
          ...(config !== undefined && {
            config: config,
            settingGroups: settingGroups,
          }),
        },
      });
      if (!response.ok) {
        throw new Error(`Failed to edit preset: ${response.message}`);
      }

      // if this is missing getPreset is out of sync
      await presetsCollection().utils.writeUpdate({
        _id: presetId,
        name: name.replace(/_/g, " "),
        ...(config !== undefined && { config }),
        ...(settingGroups !== undefined && { settingGroups }),
      });
    },
  }),
  deletePreset: createOptimisticAction<ActionType["deletePreset"]>({
    onMutate: ({ presetId }) => {
      presetsCollection().delete(presetId);
    },
    mutationFn: async ({ presetId }) => {
      const response = await operation("presets.delete", {
        params: { presetId },
      });
      if (!response.ok) {
        throw new Error(`Failed to delete preset: ${response.message}`);
      }
      await presetsCollection().utils.writeDelete(presetId);
    },
  }),
};

// --- Public API ---
export async function waitForPresetsReady(): Promise<void> {
  const lease = captureAccount();
  const collection = presetsCollection();
  await recoverCollection(collection);
  // A switched account disposed this collection; waiting would restart it.
  lease.assertCurrent();
  await collection.stateWhenReady();
}

/** Reactive. Sorted by name. */
export function getPresets(): PresetItem[] {
  return presetsReader.values().sort((a, b) => a.name.localeCompare(b.name));
}

/** Reactive. */
export function getPreset(id: string): PresetItem | undefined {
  return presetsReader.get(id);
}

export async function addPreset(
  params: ActionType["addPreset"],
): Promise<void> {
  const transaction = actions.addPreset(params);
  await transaction.when("settled");
}

export async function editPreset(
  params: ActionType["editPreset"],
): Promise<void> {
  const transaction = actions.editPreset(params);
  await transaction.when("settled");
}

export async function deletePreset(
  params: ActionType["deletePreset"],
): Promise<void> {
  const transaction = actions.deletePreset(params);
  await transaction.when("settled");
}
