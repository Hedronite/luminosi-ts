import { useId, useState } from "react";
import type { Preset } from "@hedronite/lts-tokens";
import { downloadFilename, serializeLookExport, type TokenExportFormat } from "./looksExport.js";

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fall through to execCommand when clipboard is missing, denied, or the page is not focused.
  }
  const before = document.activeElement;
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.cssText = "position:fixed;opacity:0";
  (before?.parentElement ?? document.body).append(area);
  try {
    area.focus();
    area.select();
    if (document.activeElement !== area) {
      throw new Error("copy failed");
    }
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- insecure-origin fallback for local catalog previews
    if (!document.execCommand("copy")) {
      throw new Error("copy failed");
    }
  } finally {
    area.remove();
    if (before instanceof HTMLElement) {
      before.focus();
    }
  }
}

const buttonClass =
  "rounded-md border border-line px-3 py-1 text-sm hover:border-fg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function LooksExportBar({ preset }: { readonly preset: Preset }) {
  const [status, setStatus] = useState<string | null>(null);
  const labelId = useId();

  const runCopy = (format: TokenExportFormat, label: string) => {
    void (async () => {
      setStatus(null);
      try {
        const text = await serializeLookExport(preset, format);
        await copyToClipboard(text);
        setStatus(`Copied: ${label}`);
      } catch {
        setStatus(`Copy failed: ${label}`);
      }
    })();
  };

  const runDownload = (format: TokenExportFormat, label: string) => {
    void (async () => {
      setStatus(null);
      try {
        const text = await serializeLookExport(preset, format);
        const blob = new Blob([text], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = downloadFilename(preset, format);
        anchor.click();
        URL.revokeObjectURL(url);
        setStatus(`Downloaded: ${label}`);
      } catch {
        setStatus(`Download failed: ${label}`);
      }
    })();
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="text-sm font-medium text-fg-muted">
        Export {preset.name}:
      </span>
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          runCopy("dtcg", "DTCG JSON");
        }}
      >
        Copy DTCG
      </button>
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          runDownload("dtcg", "DTCG JSON");
        }}
      >
        Download DTCG
      </button>
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          runCopy("figma", "Figma Variables JSON");
        }}
      >
        Copy Figma
      </button>
      <button
        type="button"
        className={buttonClass}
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
