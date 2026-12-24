import type { Binder, CollectionItem, Variant } from '@/api/schemas';
import { useAddToBinder } from '@/hooks/queries';
import { useAskFinish } from '@/hooks/use-ask-finish';
import { isPlanned } from '@/utils/binders';
import { pick } from '@/utils/pick';
import { showToast } from '@/utils/toast';

/**
 * Puts a card in a binder: the card itself in a planned binder, asking which
 * finish is wanted; in a
 * collection binder, which holds exact collection entries, one owned copy,
 * asking which when there are several. A card not owned cannot go in one.
 */
export function useAddCardToBinder() {
  const add = useAddToBinder();
  const askFinish = useAskFinish();

  async function addCard(
    binder: Pick<Binder, 'id' | 'name' | 'binder_type'>,
    card: { id: string; name: string },
    entries: readonly CollectionItem[],
    onSuccess?: (variant: Variant | null) => void,
  ) {
    if (isPlanned(binder)) {
      const finish = await askFinish(card.name);
      if (!finish) return;
      add.mutate(
        { binderId: binder.id, cardId: card.id, variant: finish.variant },
        { onSuccess: () => onSuccess?.(finish.variant) },
      );
      return;
    }
    if (entries.length === 0) {
      showToast({
        kind: 'info',
        title: 'Not in your collection',
        message: `“${binder.name}” holds cards you own. Add a copy first, or use a planned binder.`,
      });
      return;
    }
    let entry = entries[0];
    if (entries.length > 1) {
      const entryIndex = await pick(
        'Which copy?',
        entries.map((e) => `${e.variant ?? 'Normal'}, ${e.condition} (×${e.quantity})`),
      );
      entry = entryIndex === null ? undefined : entries[entryIndex];
    }
    if (entry)
      add.mutate(
        { binderId: binder.id, collectionItemId: entry.id },
        { onSuccess: () => onSuccess?.(null) },
      );
  }

  return { ...add, addCard };
}
