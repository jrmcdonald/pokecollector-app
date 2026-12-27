import { FlashList } from '@shopify/flash-list';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, View } from 'react-native';

import type { Deck, SearchCard } from '@/api/schemas';
import { Button } from '@/components/button';
import { CardPickerSheet } from '@/components/card-picker-sheet';
import { DeckEntryRow, EditableDeckEntryRow } from '@/components/deck-entry-row';
import { SelectionBar } from '@/components/selection-bar';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import {
  useAddDeckEntry,
  useAddDeckToCollection,
  useDeck,
  useDeleteDeck,
  useIsOnline,
  useRenameDeck,
  useSetDeckEntryQuantity,
} from '@/hooks/queries';
import { useAskFinish } from '@/hooks/use-ask-finish';
import { useBulkRemoval, useBulkRemovalAvailable } from '@/hooks/use-bulk-removal';
import { useOwnerLabel } from '@/hooks/use-owner-label';
import { useSelection } from '@/hooks/use-selection';
import { usePrefetchCardImages } from '@/hooks/use-prefetch-card-images';
import { usePullToRefresh } from '@/hooks/use-pull-to-refresh';
import { spacing, useColors } from '@/theme';
import { deckSummary, isRealDeck } from '@/utils/decks';
import { finishNamer } from '@/utils/finish';
import { showToast } from '@/utils/toast';

/**
 * A deck's cards. A planned deck says what is missing, and can be added to
 * the collection in one go, for a prebuilt deck bought after it was planned.
 * Edit changes how many copies of each card the deck lists, adds and takes
 * out cards, renames the deck or deletes it.
 */
export default function DeckDetail() {
  const { id = '', name } = useLocalSearchParams<{ id: string; name?: string }>();
  const deckId = Number(id);
  const colors = useColors();
  const online = useIsOnline();
  const deck = useDeck(deckId);
  usePrefetchCardImages(deck.data?.entries);
  const pull = usePullToRefresh(() => deck.refetch());
  const setQuantity = useSetDeckEntryQuantity(deckId);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const data = deck.data;
  const isEditing = editing && online;

  // Choosing cards to take out together (upstream 1.57.0). A Real Deck's
  // copies are released, not removed. Hidden for a day after a 404.
  const canSelect = useBulkRemovalAvailable() && online && !isEditing;
  const entries = useMemo(() => data?.entries ?? [], [data]);
  // The same card can be listed once per finish: rows go by the entry's id.
  const finishOf = useMemo(() => finishNamer(entries, (e) => e.card_id), [entries]);
  const entryIds = useMemo(() => entries.map((e) => e.id), [entries]);
  const selection = useSelection(entryIds);
  const selecting = selection.active && canSelect;
  const bulk = useBulkRemoval({ kind: 'deck', id: deckId });
  const chosen = entries.filter((e) => selection.isSelected(e.id));
  const chosenCopies = chosen.reduce((sum, e) => sum + e.required_quantity, 0);

  return (
    <ThemedView style={styles.fill}>
      <Stack.Screen
        options={{
          title: data?.name ?? name ?? '',
          unstable_headerRightItems: () =>
            selecting
              ? [
                  {
                    type: 'button',
                    label: selection.allSelected ? 'Deselect all' : 'Select all',
                    onPress: selection.allSelected ? selection.clear : selection.selectAll,
                  },
                  {
                    type: 'button',
                    label: 'Done',
                    accessibilityLabel: 'Done choosing',
                    onPress: selection.cancel,
                  },
                ]
              : data && online
                ? [
                    ...(canSelect && entries.length
                      ? [
                          {
                            type: 'button' as const,
                            label: 'Select',
                            accessibilityLabel: 'Choose cards to take out',
                            onPress: selection.enter,
                          },
                        ]
                      : []),
                    {
                      type: 'button',
                      label: isEditing ? 'Done' : 'Edit',
                      accessibilityLabel: isEditing ? 'Done editing' : 'Edit this deck',
                      onPress: () => setEditing(!isEditing),
                    },
                  ]
                : [],
        }}
      />
      {data ? (
        <FlashList
          // No recycle pool: an editing row holds copies not yet saved, and a
          // recycled cell would carry them over to another card.
          maxItemsInRecyclePool={0}
          data={data.entries ?? []}
          extraData={selecting ? selection.selected : null}
          keyExtractor={(entry) => String(entry.id)}
          refreshControl={
            <RefreshControl
              refreshing={pull.refreshing}
              onRefresh={pull.onRefresh}
              tintColor={colors.textSecondary}
            />
          }
          ListHeaderComponent={
            isEditing ? (
              <EditHeader deck={data} onAdd={() => setAdding(true)} />
            ) : (
              <Summary deck={data} />
            )
          }
          renderItem={({ item }) =>
            isEditing ? (
              <EditableDeckEntryRow
                deck={data}
                entry={item}
                finish={finishOf(item)}
                onChange={(quantity) => setQuantity.mutate({ entryId: item.id, quantity })}
              />
            ) : (
              <DeckEntryRow
                deck={data}
                entry={item}
                finish={finishOf(item)}
                selection={
                  selecting
                    ? {
                        selected: selection.isSelected(item.id),
                        onToggle: () => selection.toggle(item.id),
                      }
                    : undefined
                }
              />
            )
          }
          ListEmptyComponent={
            <EmptyState
              title="This deck has no cards"
              message={isEditing ? 'Add cards with “Add a card”.' : 'Add cards to it with Edit.'}
            />
          }
          ListFooterComponent={isEditing ? <DeleteDeck deck={data} /> : null}
        />
      ) : deck.error ? (
        <ErrorState error={deck.error} onRetry={() => deck.refetch()} />
      ) : (
        <ListSkeleton />
      )}
      {data ? <AddCardSheet deck={data} visible={adding} onClose={() => setAdding(false)} /> : null}
      {selecting ? (
        <SelectionBar
          count={chosen.length}
          copies={chosenCopies}
          action="Take out"
          busy={bulk.busy}
          onAction={() =>
            bulk.remove(
              chosen.map((e) => e.id),
              chosenCopies,
              selection.cancel,
            )
          }
        />
      ) : null}
    </ThemedView>
  );
}

function Summary({ deck }: { deck: Deck }) {
  const online = useIsOnline();
  const add = useAddDeckToCollection();
  const owner = useOwnerLabel();
  const count = (deck.entries ?? []).reduce((sum, entry) => sum + entry.required_quantity, 0);
  const planned = !isRealDeck(deck);

  const confirmAdd = () =>
    Alert.alert(
      `Add ${count} cards?`,
      `Every card in this deck is added to ${owner ?? 'your collection'}, and the deck becomes a Real Deck of those copies.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: () =>
            add.mutate(deck, {
              onSuccess: ({ real, added }) =>
                showToast(
                  real
                    ? {
                        kind: 'success',
                        title: `Added ${count} cards`,
                        message: 'This is now a Real Deck.',
                      }
                    : {
                        kind: 'info',
                        title: added.failed ? `${added.failed} cards could not be added` : 'Added',
                        message:
                          'The deck stays planned: some copies are missing or in another deck.',
                      },
                ),
            }),
        },
      ],
    );

  return (
    <View style={styles.header}>
      <ThemedText color="textSecondary">{deckSummary(deck)}</ThemedText>
      {planned && count > 0 ? (
        <Button
          title="Add all to the collection"
          variant="secondary"
          busy={add.isPending}
          disabled={!online}
          onPress={confirmAdd}
        />
      ) : null}
    </View>
  );
}

/** Above the cards while editing: what the deck adds up to, its name, and adding a card. */
function EditHeader({ deck, onAdd }: { deck: Deck; onAdd(): void }) {
  const rename = useRenameDeck();
  const askName = () =>
    Alert.prompt(
      'Rename the deck',
      undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Rename',
          onPress: (text?: string) => {
            const next = text?.trim().slice(0, 255);
            if (next && next !== deck.name) rename.mutate({ deckId: deck.id, name: next });
          },
        },
      ],
      'plain-text',
      deck.name,
    );

  return (
    <View style={styles.header}>
      <ThemedText color="textSecondary">{deckSummary(deck)}</ThemedText>
      <ThemedText variant="caption" color="textSecondary">
        {isRealDeck(deck)
          ? 'A Real Deck holds owned copies: more copies of a card need spare ones, not already in another deck. Fewer leave them in your collection.'
          : 'Change how many copies the deck lists. Taking a card down to 0 takes it out of the deck.'}
      </ThemedText>
      <View style={styles.actions}>
        <Button title="Add a card" variant="secondary" onPress={onAdd} style={styles.action} />
        <Button
          title="Rename"
          variant="secondary"
          busy={rename.isPending}
          onPress={askName}
          style={styles.action}
        />
      </View>
    </View>
  );
}

/**
 * Finds a card in the catalogue and puts one copy of it in the deck, or one
 * more. A planned deck asks which finish; a Real Deck reserves any spare copy.
 */
function AddCardSheet({
  deck,
  visible,
  onClose,
}: {
  deck: Deck;
  visible: boolean;
  onClose(): void;
}) {
  const addEntry = useAddDeckEntry();
  const askFinish = useAskFinish();
  async function add(card: SearchCard) {
    const finish = isRealDeck(deck) ? { variant: null } : await askFinish(card.name);
    if (!finish) return;
    addEntry.mutate(
      { deckId: deck.id, cardId: card.id, quantity: 1, variant: finish.variant },
      {
        onSuccess: () => {
          onClose();
          const what = [card.name, finish.variant].filter(Boolean).join(', ');
          showToast({ kind: 'success', title: `${what} added`, message: deck.name });
        },
      },
    );
  }
  return (
    <CardPickerSheet
      visible={visible}
      title={`Add to ${deck.name}`}
      onClose={onClose}
      onPick={add}
    />
  );
}

function DeleteDeck({ deck }: { deck: Deck }) {
  const remove = useDeleteDeck();
  const confirm = () =>
    Alert.alert(
      `Delete ${deck.name}?`,
      isRealDeck(deck)
        ? 'The deck is deleted. Its cards stay in your collection, free for other decks.'
        : 'The deck is deleted. Nothing in your collection changes.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            remove.mutate(deck.id, {
              onSuccess: () => {
                showToast({ kind: 'success', title: `${deck.name} deleted` });
                router.back();
              },
            }),
        },
      ],
    );
  return (
    <View style={styles.footer}>
      <Button title="Delete deck" variant="destructive" busy={remove.isPending} onPress={confirm} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { padding: spacing.md, gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1 },
  footer: { padding: spacing.md, paddingTop: spacing.xl },
});
