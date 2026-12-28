/**
 * Selectable power options for the replacement-power picker.
 * Pure helpers so the 0.25 grid logic is unit-testable.
 */

import { isPlusCompoundSvRange } from "./sv-plano-rule";

const POWER_STEP = 0.25;

/** Inclusive 0.25 grid from min to max (floats rounded to 2dp). */
export function buildPowerOptions(min: number, max: number, step = POWER_STEP): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) return [];
  const out: number[] = [];
  for (let value = min; value <= max + 1e-9; value += step) {
    out.push(Math.round(value * 100) / 100);
  }
  return out;
}

export type SelectableRangePayload = {
  sph: number[];
  cyl: number[] | null;
  supportsAdd: boolean;
};

export function selectableRangeFromVariant(input: {
  familyCode: string;
  sphMin: number;
  sphMax: number;
  cylMin: number;
  cylMax: number;
  hasAddition: boolean;
}): SelectableRangePayload {
  const blockPlano = isPlusCompoundSvRange(input.familyCode, input);
  const options = (min: number, max: number) => {
    const values = buildPowerOptions(min, max);
    return blockPlano ? values.filter((value) => value !== 0) : values;
  };
  const sph = options(input.sphMin, input.sphMax);
  const cylOptions = options(input.cylMin, input.cylMax);
  // A rectangle whose CYL span is just 0 has no CYL axis, matching the legacy
  // range payload (null = no cylinder choices).
  const cyl =
    cylOptions.length > 1 || (cylOptions.length === 1 && cylOptions[0] !== 0)
      ? cylOptions
      : null;
  return {
    sph,
    cyl,
    // Mobile hides ADD for Single Vision; keep the same rule server-side.
    supportsAdd: input.familyCode !== "SV" && input.hasAddition,
  };
}
