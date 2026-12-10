/**
 * Adding several of a set's cards to the wishlist or a planned binder in one
 * request (`POST /api/sets/{set_id}/selection`, upstream 1.65.0,
 * Git-Romer/pokecollector#507).
 *
 * Atomic: every card goes in, or nothing does and upstream answers 409
 * `set_selection_blocked` with the cards that stopped it. A card already on
 * the wishlist or in the binder is skipped, not added again. Sent with an
 * Idempotency-Key, so the client may resend it safely.
 *
 * Collection binders take an exact owned copy per card
 * (`collection_item_id`), which a set's checklist does not choose, so the app
 * sends only wishlist and planned-binder selections.
 */
import { z } from 'zod';

import type { PokeCollectorClient } from './client';
import { newIdempotencyKey } from './idempotency';

/** Upstream takes 1 to 500 distinct cards in one selection. */
export const MAX_SELECTION = 500;

export type SelectionTarget =
  | { kind: 'wishlist' }
  | { kind: 'binder'; binderId: number }
  | { kind: 'new-binder'; name: string };

export const SetSelectionResultSchema = z.looseObject({
  added: z.number(),
  skipped: z.number(),
  added_card_ids: z.array(z.string()).nullish(),
  skipped_card_ids: z.array(z.string()).nullish(),
  binder_id: z.number().nullish(),
});
export type SetSelectionResult = z.infer<typeof SetSelectionResultSchema>;

/** The request body for a target and the chosen cards. */
export function selectionBody(target: SelectionTarget, cardIds: readonly string[]) {
  const items = [...new Set(cardIds)].map((card_id) => ({ card_id }));
  switch (target.kind) {
    case 'wishlist':
      return { target: 'wishlist' as const, items };
    case 'binder':
      return { target: 'binder' as const, items, binder_id: target.binderId };
    case 'new-binder':
      return {
        target: 'binder' as const,
        items,
        new_binder: { name: target.name, binder_type: 'wishlist' as const },
      };
  }
}

export function addSetSelection(
  client: PokeCollectorClient,
  setId: string,
  target: SelectionTarget,
  cardIds: readonly string[],
  /** One per user action, the same on every resend. */
  idempotencyKey: string = newIdempotencyKey(),
): Promise<SetSelectionResult> {
  return client.request(`/api/sets/${encodeURIComponent(setId)}/selection`, {
    method: 'POST',
    json: selectionBody(target, cardIds),
    schema: SetSelectionResultSchema,
    idempotencyKey,
  });
}

const BlockerSchema = z.looseObject({
  card_id: z.string().nullish(),
  set_id: z.string().nullish(),
  binder_id: z.number().nullish(),
  reason: z.string(),
});

/** The 409's blockers, when `detail` is upstream's `set_selection_blocked`. */
export function selectionBlockers(detail: unknown): z.infer<typeof BlockerSchema>[] | null {
  const parsed = z
    .looseObject({ code: z.literal('set_selection_blocked'), blockers: z.array(BlockerSchema) })
    .safeParse(detail);
  return parsed.success ? parsed.data.blockers : null;
}

/**
 * What stopped a selection, in words: "Pikachu and Raichu are no longer in
 * this set's catalogue." Names come from the checklist the cards were
 * chosen from; a card it no longer has is named by its id.
 */
export function describeBlockers(
  blockers: readonly z.infer<typeof BlockerSchema>[],
  names: ReadonlyMap<string, string>,
): string {
  if (blockers.some((b) => b.binder_id != null)) {
    return 'That binder is gone or cannot take these cards. Choose another.';
  }
  if (blockers.some((b) => b.set_id != null)) {
    return 'This set is no longer in the catalogue.';
  }
  const cards = blockers.flatMap((b) => (b.card_id ? [names.get(b.card_id) ?? b.card_id] : []));
  if (cards.length === 0) return 'Nothing was added.';
  const shown = cards.length > 3 ? [...cards.slice(0, 3), `${cards.length - 3} more`] : cards;
  const list =
    shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
  return `Nothing was added: ${list} could not be added from this set.`;
}
