/**
 * Filing a batch's cards into a binder or Real Deck as they are added
 * (upstream 1.66.17). Filing is best effort upstream: the card is in the
 * collection whatever becomes of it, so none of this ever reads as a failed
 * add. And nothing is said to be filed unless upstream's answer says so.
 */
import type { Binder, BinderAllocation, ScanDestination } from '@/api/schemas';

/** Where scanned cards can go: a collection binder or a Real Deck, never a plan. */
export function scanDestinations(list: readonly Binder[]): Binder[] {
  // A binder from before upstream had types is a collection binder.
  return list.filter((b) =>
    ['collection', 'physical_deck'].includes(b.binder_type ?? 'collection'),
  );
}

export function isDeckDestination(binder: Pick<Binder, 'binder_type'>): boolean {
  return binder.binder_type === 'physical_deck';
}

/** Why copies were not filed. The first three are upstream's; the rest the app's. */
export type NotFiledReason =
  | 'partial'
  | 'no_unallocated_copies'
  | 'list_unavailable'
  /** Picked from search, bound for a Real Deck: the app does not file those. */
  | 'search_pick'
  /** The answer was lost, so the copy may or may not be there. */
  | 'unknown';

export interface Filing {
  /** The binder or deck. */
  name: string;
  requested: number;
  filed: number;
  /** Null when every copy was filed. */
  reason: NotFiledReason | null;
}

/**
 * What became of an added card's copies, or null for a batch with no
 * destination. No allocation at all, for a batch that had one, means the
 * list was deleted since: upstream then forgets the batch had a destination.
 */
export function filingOf(
  destination: ScanDestination | null | undefined,
  allocation: BinderAllocation | null | undefined,
  quantity: number,
): Filing | null {
  if (!allocation) {
    return destination
      ? { name: destination.name, requested: quantity, filed: 0, reason: 'list_unavailable' }
      : null;
  }
  const requested = allocation.requested ?? quantity;
  const filed = allocation.allocated ?? 0;
  return {
    name: allocation.binder_name ?? destination?.name ?? 'the binder',
    requested,
    filed,
    reason:
      filed >= requested
        ? null
        : filed > 0
          ? 'partial'
          : allocation.reason === 'list_unavailable'
            ? 'list_unavailable'
            : 'no_unallocated_copies',
  };
}

/** A row's words after "Added": "filed in Trade binder", "1 of 2 filed in Trade binder". */
export function filingLine(filing: Filing): string {
  const { name, filed, requested } = filing;
  switch (filing.reason) {
    case null:
      return `filed in ${name}`;
    case 'partial':
      return `${filed} of ${requested} filed in ${name}`;
    case 'no_unallocated_copies':
      return `not filed: no free copies for ${name}`;
    case 'list_unavailable':
      return `not filed: ${name} is gone`;
    case 'search_pick':
      return `from search, so not filed in ${name}`;
    case 'unknown':
      return `check ${name}: no answer about filing it`;
  }
}

/** One message for a whole "Add all", or null when every card was filed. */
export function filingSummary(
  filings: readonly (Filing | null | undefined)[],
): { title: string; message: string } | null {
  const short = filings.filter((f): f is Filing => !!f && f.reason !== null);
  const first = short[0];
  if (!first) return null;
  const cards = short.length === 1 ? '1 card was' : `${short.length} cards were`;
  const sure = short.every((f) => f.reason !== 'unknown');
  return {
    title: sure ? `Not everything was filed in ${first.name}` : `Check ${first.name}`,
    message: `${cards} added to the collection but ${sure ? 'not fully filed' : 'may not be filed'}. The list says which.`,
  };
}
