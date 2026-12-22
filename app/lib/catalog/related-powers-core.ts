/**
 * Pure related-power picker (no Prisma) so it is unit-testable.
 * Mirrors the legacy pickRelatedLenses behaviour (app/lib/related-lenses.ts).
 */
import {
  isSameSphCylPower,
  powerDistance,
  toPowerNumber,
} from "@/app/lib/power-distance";

export type RelatedPowerCandidate = {
  id: string;
  sph: unknown;
  cyl?: unknown | null;
};

function normalize(candidate: RelatedPowerCandidate) {
  return { sph: Number(candidate.sph), cyl: toPowerNumber(candidate.cyl) };
}

/** Pure picker: never the same power, nearest first, unique powers. */
export function pickRelatedPowers<T extends RelatedPowerCandidate>(
  candidates: T[],
  current: RelatedPowerCandidate,
  limit = 5
): T[] {
  const currentPower = normalize(current);
  const others = candidates.filter(
    (row) =>
      row.id !== current.id && !isSameSphCylPower(normalize(row), currentPower)
  );
  if (others.length === 0) return [];

  const seenPower = new Set<string>();
  const picked: T[] = [];
  const sorted = [...others].sort(
    (a, b) =>
      powerDistance(normalize(a), currentPower) -
      powerDistance(normalize(b), currentPower)
  );
  for (const row of sorted) {
    const power = normalize(row);
    const key = `${power.sph}|${power.cyl ?? ""}`;
    if (seenPower.has(key)) continue;
    seenPower.add(key);
    picked.push(row);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** Mobile/web send display types; accept enum, kebab or label forms. */
export function legacyLensTypeToEnum(
  raw: string | null | undefined
): "SINGLE_VISION" | "KRYPTOK" | "PROGRESSIVE" | null {
  const key = (raw ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (!key) return null;
  if (key === "singlevision" || key === "sv") return "SINGLE_VISION";
  if (key === "kryptok" || key === "kt") return "KRYPTOK";
  if (key === "progressive" || key === "v2") return "PROGRESSIVE";
  return null;
}
