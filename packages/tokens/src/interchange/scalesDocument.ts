import { duration, easing, elevation, radius, spacing, type } from "../scales.js";

type DtcgLeaf = { readonly $type: string; readonly $value: string | number };

const num = (n: number): DtcgLeaf => ({ $type: "number", $value: n });
const dim = (value: string): DtcgLeaf => ({ $type: "dimension", $value: value });
const str = (value: string): DtcgLeaf => ({ $type: "string", $value: value });

/** Shared interface scales for DTCG export (same document on every look). */
export function scalesDtcgGroup(): Record<string, Record<string, DtcgLeaf | Record<string, DtcgLeaf>>> {
  const typeGroup: Record<string, Record<string, DtcgLeaf>> = {};
  for (const [name, step] of Object.entries(type)) {
    typeGroup[name] = {
      size: dim(`${String(step.size)}rem`),
      lineBox: dim(`${String(step.lineBox)}rem`),
      leading: num(step.leading),
    };
  }

  const spacingGroup: Record<string, DtcgLeaf> = {};
  for (const [name, rem] of Object.entries(spacing)) {
    spacingGroup[name] = dim(`${String(rem)}rem`);
  }

  const radiusGroup: Record<string, DtcgLeaf> = {};
  for (const [name, rem] of Object.entries(radius)) {
    radiusGroup[name] = dim(`${String(rem)}rem`);
  }

  const durationGroup: Record<string, DtcgLeaf> = {};
  for (const [name, ms] of Object.entries(duration)) {
    durationGroup[name] = dim(`${String(ms)}ms`);
  }

  const elevationGroup: Record<string, DtcgLeaf> = {};
  for (const [name, shadow] of Object.entries(elevation)) {
    elevationGroup[name] = str(shadow);
  }

  const easingGroup: Record<string, DtcgLeaf> = {};
  for (const [name, curve] of Object.entries(easing)) {
    easingGroup[name] = str(curve);
  }

  return {
    type: typeGroup,
    spacing: spacingGroup,
    radius: radiusGroup,
    duration: durationGroup,
    elevation: elevationGroup,
    easing: easingGroup,
  };
}
