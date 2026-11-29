import { createSignal, JSXElement, onCleanup, onMount } from "solid-js";

import { createBinding } from "#app/binding.ts";

import { useRef } from "../../hooks/useRef";

type DownloadOptions = { filename: string; data: Blob };
const triggerDownload = createBinding<(options: DownloadOptions) => void>();

export function download(options: DownloadOptions): void {
  triggerDownload.require("Download is not mounted")(options);
}

export function Download(): JSXElement {
  const [linkRef, link] = useRef<HTMLAnchorElement>();
  const [target, setTarget] = createSignal({ url: "", filename: "" });
  const trigger = (options: DownloadOptions): void => {
    const url = URL.createObjectURL(options.data);
    setTarget({ url, filename: options.filename });
    link()?.click();
    setTarget({ url: "", filename: "" });
    // Defer revocation so the browser can start reading the blob URL after click.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  onMount(() => onCleanup(triggerDownload.bind(trigger)));
  return (
    <a
      ref={linkRef}
      class="hidden"
      href={target().url}
      download={target().filename}
    ></a>
  );
}
