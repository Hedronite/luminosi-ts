import { useState } from "react";
import type { Preset } from "@hedronite/lts-tokens";
import { copyText } from "./CopyButton";
import { downloadFilename, serializeLookExport, type TokenExportFormat } from "./looksExport.js";

function execCopy(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- insecure-origin fallback matches CopyButton
  return document.execCommand("copy");
}

async function exportText(preset: Preset, format: TokenExportFormat): Promise<string> {
  return serializeLookExport(preset, format);
}

export function LooksExportBar({ preset }: { readonly preset: Preset }) {
  const [status, setStatus] = useState<string | null>(null);

  const runCopy = (format: TokenExportFormat, label: string) => {
    void (async () => {
      setStatus(null);
      const text = await exportText(preset, format);
      await copyText(text, { clipboard: navigator.clipboard, execCopy });
      setStatus(`Copied: ${label}`);
    })();
  };

  const runDownload = (format: TokenExportFormat, label: string) => {
    void (async () => {
      setStatus(null);
      const text = await exportText(preset, format);
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = downloadFilename(preset, format);
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus(`Downloaded: ${label}`);
    })();
  };

  return (
    <div className="mt-3 flex flex-wrap gap-2" aria-label={`Export tokens for ${preset.name}`}>
      <button
        type="button"
        className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-fg-muted"
        onClick={() => {
          runCopy("dtcg", "DTCG JSON");
        }}
      >
        Copy DTCG
      </button>
      <button
        type="button"
        className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-fg-muted"
        onClick={() => {
          runDownload("dtcg", "DTCG JSON");
        }}
      >
        Download DTCG
      </button>
      <button
        type="button"
        className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-fg-muted"
        onClick={() => {
          runCopy("figma", "Figma Variables JSON");
        }}
      >
        Copy Figma
      </button>
      <button
        type="button"
        className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-fg-muted"
        onClick={() => {
          runDownload("figma", "Figma Variables JSON");
        }}
      >
        Download Figma
      </button>
      {status === null ? null : (
        <span className="self-center text-xs text-fg-muted" role="status">
          {status}
        </span>
      )}
    </div>
  );
}