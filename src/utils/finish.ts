/**
 * The finish a planned binder or deck asks for (upstream 1.67.1): one of
 * upstream's variants, or none, which is any finish.
 */
export const ANY_FINISH = 'Any finish';

/**
 * What to call each entry's finish in a list. An entry for any finish says
 * nothing, as it always did, unless the same card is also listed for a
 * particular one: then it says "Any finish", to tell the two apart.
 */
export function finishNamer<T extends { variant?: string | null }>(
  entries: readonly T[],
  cardId: (entry: T) => string,
): (entry: T) => string | null {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const entry of entries) {
    const id = cardId(entry);
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return (entry) => entry.variant || (repeated.has(cardId(entry)) ? ANY_FINISH : null);
}
