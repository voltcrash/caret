import { openFilePicker } from "../../components/common/FilePicker";
import { FontNameSchema } from "@caret/schemas/fonts";
import { Command, withValidation } from "../types";
import { buildCommandForConfigKey } from "../util";
import FileStorage from "../../utils/file-storage";
import { importLocalFile } from "../../utils/local-file-upload";

import { showNoticeNotification } from "../../states/notifications";
import { peekConfig } from "../../config/store";
import { setConfig } from "../../config/setters";
import { applyFontFamily } from "../../ui";

const fromMeta = buildCommandForConfigKey("fontFamily");

if (fromMeta.subgroup) {
  fromMeta.subgroup.list.push({
    id: "customFont",
    display: "Custom font...",
    icon: "fa-font",
    alias: "custom font options",
    subgroup: {
      title: "Custom font...",
      list: [
        withValidation({
          id: "customFontName",
          display: "Custom name...",
          icon: "fa-font",
          alias: "custom font name",
          input: true,
          validation: {
            schema: FontNameSchema,
          },
          defaultValue: (): string => {
            return peekConfig().fontFamily.replace(/_/g, " ");
          },
          exec: ({ input }): void => {
            if (input === undefined || input === "") return;
            const fontName = input.replaceAll(/ /g, "_");
            setConfig("fontFamily", fontName);
          },
        }),
        {
          id: "customLocalFont",
          display: "Local font...",
          icon: "fa-file-import fa-fw",
          alias: "upload font",
          available: async (): Promise<boolean> => {
            return !(await FileStorage.hasFile("LocalFontFamilyFile"));
          },
          exec: async (): Promise<void> => {
            openFilePicker({
              accept: "font/woff,font/woff2,font/ttf,font/otf",
              onFile: async (file, cleanup) => {
                try {
                  if (file) {
                    await importLocalFile("font", file, applyFontFamily);
                  }
                } finally {
                  cleanup();
                }
              },
            });
          },
        },
        {
          id: "removeLocalFont",
          display: "Remove local font",
          icon: "fa-trash",
          alias: "remove font",
          available: async (): Promise<boolean> => {
            return await FileStorage.hasFile("LocalFontFamilyFile");
          },
          exec: async (): Promise<void> => {
            try {
              await FileStorage.deleteFile("LocalFontFamilyFile");
              await applyFontFamily();
            } catch (e) {
              showNoticeNotification(
                `Error removing font: ${(e as Error).message}`,
              );
            }
          },
        },
      ],
    },
  });
}

const commands: Command[] = [fromMeta];

export default commands;
