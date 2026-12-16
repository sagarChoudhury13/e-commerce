// Clamp user-supplied pagination: skip is a non-negative int (NaN/negative
// become 0), take is an int in [1, maxTake] falling back to defaultTake.
export function parsePagination(
  query: { skip?: unknown; take?: unknown },
  defaultTake: number,
  maxTake = 50,
): { skip: number; take: number } {
  const skipRaw = Number(query.skip);
  const skip = Number.isInteger(skipRaw) && skipRaw > 0 ? skipRaw : 0;

  const takeRaw = Number(query.take);
  const take =
    Number.isInteger(takeRaw) && takeRaw > 0
      ? Math.min(takeRaw, maxTake)
      : defaultTake;

  return { skip, take };
}
