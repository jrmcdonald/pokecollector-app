import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import type { Deck, DeckEntry } from '@/api/schemas';
import { entryCode, entryMissing } from '@/utils/decks';

import { CardImage } from './card-image';
import { EditableCardRow } from './editable-card-row';
import { ListRow } from './list-row';
import { ThemedText } from './themed-text';

export { SAVE_DELAY_MS } from './editable-card-row';

/**
 * One card of a deck: how many the deck needs and, for a planned deck, how
 * many are still missing, in words so it never rests on colour.
 */
export function DeckEntryRow({
  deck,
  entry,
  finish = entry.variant,
  selection,
}: {
  deck: Pick<Deck, 'binder_type'>;
  entry: DeckEntry;
  /** The finish the deck asks for, in words (see `finishNamer`). */
  finish?: string | null;
  /** Choosing cards to take out together: a tap toggles the row. */
  selection?: { selected: boolean; onToggle(): void };
}) {
  const card = entry.card ?? { id: entry.card_id, name: entry.card_id };
  const code = entryCode(entry);
  const missing = entryMissing(deck, entry);
  const copies = `${entry.required_quantity} ${entry.required_quantity === 1 ? 'copy' : 'copies'}`;
  return (
    <ListRow
      title={card.name}
      subtitle={[code, finish, copies].filter(Boolean).join(' · ')}
      // A finish must not push the copies out of sight.
      subtitleLines={2}
      leading={<CardImage card={card} size="small" style={styles.image} />}
      trailing={
        missing > 0 ? (
          <ThemedText variant="label" color="textSecondary">
            {missing} missing
          </ThemedText>
        ) : null
      }
      accessibilityLabel={[
        card.name,
        code,
        finish,
        copies,
        missing > 0 ? `${missing} missing` : null,
      ]
        .filter(Boolean)
        .join(', ')}
      checked={selection?.selected}
      onPress={
        selection
          ? selection.onToggle
          : () => router.push({ pathname: '/card/[id]', params: { id: entry.card_id } })
      }
    />
  );
}

/** A deck's card while the deck is being edited (see `EditableCardRow`). */
export function EditableDeckEntryRow({
  deck,
  entry,
  finish = entry.variant,
  disabled = false,
  onChange,
}: {
  deck: Pick<Deck, 'binder_type'>;
  entry: DeckEntry;
  finish?: string | null;
  disabled?: boolean;
  onChange(quantity: number): void;
}) {
  const missing = entryMissing(deck, entry);
  const name = entry.card?.name ?? entry.card_id;
  return (
    <EditableCardRow
      card={{ ...(entry.card ?? { name: entry.card_id }), id: entry.card_id }}
      controlLabel={finish ? `${name}, ${finish}` : name}
      detail={[entryCode(entry), finish, missing > 0 ? `${missing} missing` : null]}
      quantity={entry.required_quantity}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

const styles = StyleSheet.create({
  image: { width: 40 },
});
