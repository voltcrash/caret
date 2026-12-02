import { openFilePicker } from "../../components/common/FilePicker";
import { Command } from "../types";
import { buildCommandForConfigKey } from "../util";
import FileStorage from "../../utils/file-storage";
import { importLocalFile } from "../../utils/local-file-upload";
import { applyCustomBackground } from "../../controllers/theme-controller";
import { showNoticeNotification } from "../../states/notifications";
import { peekConfig } from "../../config/store";
import { setConfig } from "../../config/setters";

const fromMeta = buildCommandForConfigKey("customBackground");

const customBackgroundCommand: Command = {
  id: "customBackground",
  display: "Custom background...",
  icon: "fa-image",
  subgroup: {
    title: "Custom background...",
    list: [
      fromMeta,
      {
        id: "customLocalBackground",
        display: "Local background...",
        icon: "fa-file-import fa-fw",
        alias: "upload background",
        available: async (): Promise<boolean> => {
          return !(await FileStorage.hasFile("LocalBackgroundFile"));
        },
        exec: async (): Promise<void> => {
          openFilePicker({
            accept: "image/*",
            onFile: async (file, cleanup) => {
              try {
                if (file) {
                  await importLocalFile(
                    "background",
                    file,
                    applyCustomBackground,
                  );
                }
              } finally {
                cleanup();
              }
            },
          });
        },
      },
      {
        id: "removeCustomBackground",
        display: "Remove custom background",
        icon: "fa-trash",
        available: async (): Promise<boolean> => {
          return (
            (await FileStorage.hasFile("LocalBackgroundFile")) ||
            peekConfig().customBackground !== ""
          );
        },
        exec: async (): Promise<void> => {
          try {
            await FileStorage.deleteFile("LocalBackgroundFile");
            setConfig("customBackground", "");
            await applyCustomBackground();
          } catch (e) {
            showNoticeNotification(
              `Error removing background: ${(e as Error).message}`,
            );
          }
        },
      },
    ],
  },
};

const commands: Command[] = [customBackgroundCommand];

export default commands;
