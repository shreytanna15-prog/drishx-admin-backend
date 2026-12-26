export function pickerModeForActiveGroupCount(
  count: number
): "legacy_list" | "grouped" | "cards" {
  if (count <= 0) return "legacy_list";
  if (count === 1) return "grouped";
  return "cards";
}
