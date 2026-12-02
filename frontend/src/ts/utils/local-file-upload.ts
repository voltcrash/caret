import { showNoticeNotification } from "../states/notifications";
import FileStorage from "./file-storage";

type LocalFileKind = "background" | "font";

const specs = {
  background: {
    storageKey: "LocalBackgroundFile",
    isSupported: (file: File) =>
      /image\/(jpeg|jpg|png|gif|webp)/.test(file.type),
    unsupportedMessage: "Unsupported image format",
    errorPrefix: "Error uploading background",
  },
  font: {
    storageKey: "LocalFontFamilyFile",
    isSupported: (file: File) =>
      /font\/(woff|woff2|ttf|otf)/.test(file.type) ||
      /\.(woff|woff2|ttf|otf)$/i.test(file.name),
    unsupportedMessage:
      "Unsupported font format, must be woff, woff2, ttf or otf.",
    errorPrefix: "Error uploading font",
  },
} as const;

async function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export async function importLocalFile(
  kind: LocalFileKind,
  file: File,
  onStored: () => Promise<void> | void,
): Promise<boolean> {
  const spec = specs[kind];
  if (!spec.isSupported(file)) {
    showNoticeNotification(spec.unsupportedMessage);
    return false;
  }

  try {
    const dataUrl = await readFileAsDataURL(file);
    await FileStorage.storeFile(spec.storageKey, dataUrl);
    await onStored();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showNoticeNotification(`${spec.errorPrefix}: ${message}`);
    return false;
  }
}
