/**
 * Formats nutrient numbers for display only.
 *
 * Values are truncated to one decimal place, never rounded. Underlying
 * calculation, persistence and aggregation precision is untouched.
 */
export function formatNutrientValue(
  value: number | null | undefined,
): string {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return 'Missing';
  }
  if (value === 0) return '0.0';

  // tiny epsilon protects against binary artifacts such as 0.3 * 10 = 2.999...
  // while keeping genuine three-decimal data strictly truncated.
  const truncatedTenths = Math.floor((value + 1e-9) * 10);
  return (truncatedTenths / 10).toFixed(1);
}

export function formatNutrientAmount(
  value: number | null | undefined,
  unit: string,
): string {
  const formatted = formatNutrientValue(value);
  return formatted === 'Missing' ? 'Missing' : `${formatted} ${unit}`;
}
