import { neutral, presets, type Preset } from "@hedronite/lts-tokens";
import { createContext, useContext, useEffect, useState } from "react";

function storedPreset(): Preset {
  try {
    return presets.find((preset) => preset.id === window.localStorage.getItem("lts-catalog-preset")) ?? neutral;
  } catch {
    return neutral;
  }
}

/** A pre-set root data-preset (a link, or the Web-TOPS render rig) wins over storage and the default. */
function initialPreset(): Preset {
  return presets.find((preset) => preset.id === document.documentElement.dataset["preset"]) ?? storedPreset();
}

/** The token preset the catalog is showing; a per-viewer convenience, remembered when storage allows. */
export function usePresetState(): readonly [Preset, (preset: Preset) => void] {
  const [preset, setPreset] = useState<Preset>(initialPreset);
  useEffect(() => {
    document.documentElement.dataset["preset"] = preset.id;
    // A phone's browser bar takes the look's surface, for whichever scheme is in effect.
    const surface = getComputedStyle(document.documentElement).getPropertyValue("--lts-surface").trim();
    if (surface !== "") document.querySelector('meta[name="theme-color"]')?.setAttribute("content", surface);
    try {
      window.localStorage.setItem("lts-catalog-preset", preset.id);
    } catch {
      // Storage can be unavailable (private windows, blocked site data); the choice just isn't remembered.
    }
  }, [preset]);
  return [preset, setPreset];
}

export const PresetContext = createContext<Preset>(neutral);

export function usePreset(): Preset {
  return useContext(PresetContext);
}
