import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import {
  CONDITIONS,
  VARIANTS,
  type Card,
  type CollectionItem,
  type Condition,
  type Variant,
} from '@/api/schemas';
import { Button } from '@/components/button';
import { CardBinders, CardDecks } from '@/components/card-lists';
import { CardImage, frameForVariant } from '@/components/card-image';
import { Chips } from '@/components/chips';
import { FindForSale } from '@/components/find-for-sale';
import { HoloArt } from '@/components/holo-art';
import { Icon } from '@/components/icon';
import { PriceHistory } from '@/components/price-history';
import { PrintingDetailsPicker } from '@/components/printing-details-picker';
import { QuantityStepper } from '@/components/quantity-stepper';
import { ErrorState, GridSkeleton } from '@/components/states';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { WishlistButton } from '@/components/wishlist-button';
import {
  useAddToCollection,
  useBinderContents,
  useBinders,
  useCard,
  useCardPhoto,
  useCollection,
  useDeckContents,
  useHoloEffectsSetting,
  useIsOnline,
  usePriceHistory,
  useSetQuantity,
  useUpdateCopy,
} from '@/hooks/queries';
import { useAddCardToBinder } from '@/hooks/use-add-card-to-binder';
import { useArtistsAvailable } from '@/hooks/use-artists';
import { useLargeText } from '@/hooks/use-large-text';
import { usePullToRefresh } from '@/hooks/use-pull-to-refresh';
import { useOwnerLabel } from '@/hooks/use-owner-label';
import { useSetRef } from '@/hooks/use-set-ref';
import { minTapTarget, radius, spacing, useColors } from '@/theme';
import { binderKind, bindersOnly } from '@/utils/binders';
import { CameraDeniedError, takeCardPhoto, type PhotoSource } from '@/utils/card-photo';
import { entriesForCard } from '@/utils/collection';
import { holoStyleFor } from '@/utils/holo';
import { hasCatalogueImage } from '@/utils/images';
import { pick } from '@/utils/pick';
import { cardLang, detailValue } from '@/utils/printing-details';
import { showToast } from '@/utils/toast';
import { formatPrice, formatQuote, priceQuote, quoteSource, spokenQuote } from '@/utils/pricing';
import { defaultVariant } from '@/utils/variants';

export default function CardDetail() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const card = useCard(id);
  const collection = useCollection();
  const history = usePriceHistory(id);
  const decks = useDeckContents();
  const binders = useBinderContents();
  const pull = usePullToRefresh(() =>
    Promise.all([
      card.refetch(),
      collection.refetch(),
      history.refetch(),
      decks.refetch(),
      binders.refetch(),
    ]),
  );
  const online = useIsOnline();
  // From Home's startup read; a card's page never asks for it.
  const holoEffects = useHoloEffectsSetting({ cachedOnly: true });
  const entries = entriesForCard(collection.data, id);
  const setRef = useSetRef(id, card.data?.set_id);

  // The name is the large heading under the card; the bar shows it only once
  // that heading has scrolled out of view, so it is never on screen twice.
  const [headingBottom, setHeadingBottom] = useState(Number.POSITIVE_INFINITY);
  const [showTitle, setShowTitle] = useState(false);

  const c = card.data;
  const holo = entries.some((e) => frameForVariant(e.variant) === 'holo');
  return (
    <ThemedView style={styles.fill}>
      <Stack.Screen options={{ title: showTitle ? (c?.name ?? '') : '' }} />
      {c ? (
        <ScrollView
          contentContainerStyle={styles.content}
          scrollEventThrottle={32}
          onScroll={(event) => {
            const past = event.nativeEvent.contentOffset.y > headingBottom;
            if (past !== showTitle) setShowTitle(past);
          }}
          refreshControl={
            <RefreshControl
              refreshing={pull.refreshing}
              onRefresh={pull.onRefresh}
              tintColor={colors.textSecondary}
            />
          }>
          <HoloArt
            // Official art only, as upstream: never the owner's own photo.
            look={
              !c.is_custom && (c.images_large || c.images_small)
                ? holoStyleFor(
                    c,
                    entries.map((e) => e.variant),
                  )
                : null
            }
            enabled={holoEffects}
            style={styles.image}
            borderRadius={radius.md}>
            <CardImage
              card={c}
              size="large"
              style={styles.imageFrame}
              frame={holo ? 'holo' : 'plain'}
              photoItemId={entries.find((e) => e.has_scan_photo)?.id}
            />
          </HoloArt>
          {hasCatalogueImage(c) ? null : (
            <OwnPhoto cardId={c.id} entries={entries} disabled={!online} />
          )}
          <View
            style={styles.heading}
            onLayout={(event) => {
              const { y, height } = event.nativeEvent.layout;
              setHeadingBottom(y + height / 2);
            }}>
            <ThemedText variant="title">{c.name}</ThemedText>
            <View style={styles.tags}>
              {[setRef?.name ?? c.set_id?.toUpperCase(), c.number, c.rarity]
                .filter((t): t is string => !!t)
                .map((tag, i) => (
                  <ThemedView key={`${i}-${tag}`} background="surfaceRaised" style={styles.tag}>
                    <ThemedText variant={i === 1 ? 'figureSmall' : 'caption'}>{tag}</ThemedText>
                  </ThemedView>
                ))}
            </View>
            {c.artist?.trim() ? <Illustrator name={c.artist.trim()} /> : null}
          </View>

          <Prices card={c} />
          <PriceHistory cardId={c.id} />
          <FindForSale card={setRef ? { ...c, set_ref: setRef } : c} />

          {!online ? (
            <ThemedText variant="caption" color="textSecondary">
              Offline: changes need a connection.
            </ThemedText>
          ) : null}

          <Owned entries={entries} disabled={!online} />
          <CardBinders cardId={c.id} />
          <CardDecks cardId={c.id} />
          <AddCopies card={c} disabled={!online} />
          <AddToBinder card={c} entries={entries} disabled={!online} />
        </ScrollView>
      ) : card.error ? (
        <ErrorState error={card.error} onRetry={() => card.refetch()} />
      ) : (
        <GridSkeleton columns={1} rows={1} />
      )}
    </ThemedView>
  );
}

/**
 * Who drew the card. A link to every card they drew (upstream 1.59.0's
 * artist checklist), or plain text on a server that has answered that it
 * has no artist pages.
 */
function Illustrator({ name }: { name: string }) {
  const available = useArtistsAvailable();
  const colors = useColors();
  if (!available) {
    return (
      <ThemedText variant="caption" color="textSecondary">
        Illustrated by {name}
      </ThemedText>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Illustrated by ${name}`}
      accessibilityHint="Shows every card they illustrated, and which you own"
      onPress={() => router.push({ pathname: '/artist/[name]', params: { name } })}
      hitSlop={spacing.sm}
      style={({ pressed }) => [styles.illustrator, pressed && styles.pressed]}>
      <Icon name="paintbrush.pointed" size={14} color="accent" />
      <ThemedText variant="caption" color="textSecondary">
        Illustrated by{' '}
        <ThemedText variant="caption" style={{ color: colors.accent }}>
          {name}
        </ThemedText>
      </ThemedText>
      <Icon name="chevron.right" size={12} color="textSecondary" />
    </Pressable>
  );
}

/**
 * For a card the catalogue has no picture of: the owner's own photo of their
 * copy, taken or chosen here. Upstream keeps one per card per account, so it
 * goes with any of the copies, and every copy shows it. Only the owner sees
 * it; the catalogue is unchanged.
 */
function OwnPhoto({
  cardId,
  entries,
  disabled,
}: {
  cardId: string;
  entries: CollectionItem[];
  disabled: boolean;
}) {
  const photo = useCardPhoto();
  const [preparing, setPreparing] = useState(false);
  const copy = entries[0];
  if (!copy) {
    return (
      <ThemedText variant="caption" color="textSecondary" style={styles.photoNote}>
        No picture of this card yet. Add a copy to your collection to give it your own photo.
      </ThemedText>
    );
  }
  const hasPhoto = entries.some((e) => e.has_scan_photo);

  async function add(source: PhotoSource) {
    if (!copy) return;
    setPreparing(true);
    try {
      const file = await takeCardPhoto(source);
      if (file) photo.set.mutate({ itemId: copy.id, cardId, photo: file });
    } catch (error) {
      if (error instanceof CameraDeniedError) {
        Alert.alert('Camera access is off', 'Allow it in Settings to photograph your card.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]);
      } else {
        showToast({ kind: 'error', title: 'Could not use that photo' });
      }
    } finally {
      setPreparing(false);
    }
  }

  async function choose() {
    const options = ['Take a photo', 'Choose from library', ...(hasPhoto ? ['Remove photo'] : [])];
    const index = await pick('Your photo of this card', options, {
      destructive: hasPhoto ? [2] : [],
    });
    if (index === 0) await add('camera');
    else if (index === 1) await add('library');
    else if (index === 2 && copy) {
      Alert.alert('Remove your photo?', 'The card shows no picture again.', [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => photo.remove.mutate({ itemId: copy.id, cardId }),
        },
      ]);
    }
  }

  return (
    <View style={styles.photo}>
      <Button
        title={hasPhoto ? 'Change your photo' : 'Add a photo of your copy'}
        variant="secondary"
        busy={preparing || photo.set.isPending || photo.remove.isPending}
        disabled={disabled}
        accessibilityHint="The catalogue has no picture of this card. Only you see your photo."
        onPress={choose}
      />
      {hasPhoto ? null : (
        <ThemedText variant="caption" color="textSecondary" style={styles.photoNote}>
          No picture of this card in the catalogue. A photo of your copy shows here and in your
          lists, only for you.
        </ThemedText>
      )}
    </View>
  );
}

function Prices({ card }: { card: Card }) {
  const colors = useColors();
  const largeText = useLargeText();
  const rows: [string, number | null | undefined][] = [
    ['Market', card.price_market],
    ['Low', card.price_low],
    ['30-day', card.price_avg30],
  ];
  if (card.variants_reverse || card.price_trend_holo) {
    rows.push(['Reverse', card.price_trend_holo]);
  }
  // Upstream 1.58.4: with nothing from Cardmarket, TCGplayer's price for the
  // card's usual printing, converted, as the web UI shows it.
  const quote = priceQuote(card);
  const estimate = quote.source === 'tcgplayer' ? quote : null;
  return (
    <ThemedView background="surface" style={[styles.panel, { borderColor: colors.border }]}>
      <View
        accessible
        accessibilityLabel={
          estimate
            ? `Estimated price: ${spokenQuote(estimate)}`
            : `Trend price: ${formatPrice(card.price_trend)}`
        }>
        <View style={styles.trend}>
          <ThemedText variant="overline" color="textSecondary">
            {estimate ? 'Estimate' : 'Trend'}
          </ThemedText>
          <ThemedText variant="figure" style={styles.trendValue}>
            {estimate ? formatQuote(estimate) : formatPrice(card.price_trend)}
          </ThemedText>
        </View>
        {/* Under the figure, not beside it: the row has room for the two only. */}
        {estimate ? (
          <ThemedText variant="caption" color="textSecondary" style={styles.trendSource}>
            {quoteSource(estimate)}
          </ThemedText>
        ) : null}
      </View>
      <View style={[styles.priceTiles, largeText && styles.stacked]}>
        {rows.map(([label, value]) => (
          <ThemedView
            key={label}
            background="surfaceRaised"
            style={styles.priceTile}
            accessible
            accessibilityLabel={`${label}: ${formatPrice(value)}`}>
            <ThemedText variant="caption" color="textSecondary">
              {label}
            </ThemedText>
            <ThemedText variant="figureSmall" numberOfLines={1} adjustsFontSizeToFit>
              {formatPrice(value)}
            </ThemedText>
          </ThemedView>
        ))}
      </View>
      <ThemedText variant="caption" color="textSecondary">
        {estimate
          ? 'Cardmarket has no price for this card, so it is valued from TCGplayer’s English market, in dollars converted to euros.'
          : 'Cardmarket, in euros.'}
      </ThemedText>
    </ThemedView>
  );
}

function Owned({ entries, disabled }: { entries: CollectionItem[]; disabled: boolean }) {
  const setQuantity = useSetQuantity();
  const colors = useColors();
  const owner = useOwnerLabel();
  const [editing, setEditing] = useState<number | null>(null);
  if (entries.length === 0) return null;

  const change = (item: CollectionItem, quantity: number) => {
    if (quantity > 0) {
      setQuantity.mutate({ item, quantity });
      return;
    }
    Alert.alert(
      owner ? `Remove from ${owner}?` : 'Remove from collection?',
      `${item.variant ?? 'Normal'}, ${item.condition}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => setQuantity.mutate({ item, quantity }),
        },
      ],
    );
  };

  return (
    <ThemedView background="surface" style={[styles.panel, { borderColor: colors.border }]}>
      <ThemedText variant="heading">{owner ? `In ${owner}` : 'In your collection'}</ThemedText>
      {entries.map((item) => {
        // Labels: an effect's id is not for showing.
        const details = (item.printing_details ?? []).map((d) => d.name);
        const open = editing === item.id;
        const quote = priceQuote(item.card, item.variant);
        const source = quoteSource(quote);
        return (
          <View key={item.id} style={styles.entry}>
            <View style={styles.ownedRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.variant ?? 'Normal'}, ${item.condition}${details.length ? `, ${details.join(', ')}` : ''}`}
                accessibilityHint={
                  open ? 'Closes the editor' : 'Change variant, condition or printing details'
                }
                disabled={disabled}
                onPress={() => setEditing(open ? null : item.id)}
                style={({ pressed }) => [styles.ownedText, pressed && styles.pressed]}>
                <View style={styles.variantLine}>
                  <ThemedText variant="label">{item.variant ?? 'Normal'}</ThemedText>
                  <Icon name={open ? 'chevron.up' : 'pencil'} size={13} color="accent" />
                </View>
                <ThemedText variant="caption" color="textSecondary">
                  {[item.condition, ...details].join(' · ')} · {formatQuote(quote)} each
                </ThemedText>
                {source ? (
                  <ThemedText variant="caption" color="textSecondary">
                    {source}
                  </ThemedText>
                ) : null}
              </Pressable>
              <QuantityStepper
                label={`${item.variant ?? 'Normal'} ${item.condition}`}
                value={item.quantity}
                onChange={(q) => change(item, q)}
                disabled={disabled}
              />
            </View>
            {open ? <EditCopy item={item} onDone={() => setEditing(null)} /> : null}
          </View>
        );
      })}
    </ThemedView>
  );
}

/** Variant, condition and printing details of one copy, saved together. */
function EditCopy({ item, onDone }: { item: CollectionItem; onDone(): void }) {
  const update = useUpdateCopy();
  const initialVariant = (VARIANTS as readonly string[]).includes(item.variant ?? 'Normal')
    ? ((item.variant ?? 'Normal') as Variant)
    : 'Normal';
  const initialCondition = (CONDITIONS as readonly string[]).includes(item.condition)
    ? (item.condition as Condition)
    : 'NM';
  const [variant, setVariant] = useState<Variant>(initialVariant);
  const [condition, setCondition] = useState<Condition>(initialCondition);
  // What goes back is each detail's id: an effect's label sent as a name
  // would be saved as a custom detail in its place.
  const [details, setDetails] = useState<string[]>((item.printing_details ?? []).map(detailValue));
  const card = item.card;
  const identity = card ? { cardId: card.id, lang: item.lang ?? cardLang(card), variant } : null;

  return (
    <View style={styles.editor}>
      <Chips<Variant>
        label="Variant"
        options={VARIANTS.map((v) => ({ value: v, label: v }))}
        value={variant}
        onChange={setVariant}
      />
      <Chips<Condition>
        label="Condition"
        options={CONDITIONS.map((c) => ({ value: c, label: c }))}
        value={condition}
        onChange={setCondition}
      />
      <PrintingDetailsPicker
        value={details}
        onChange={setDetails}
        identity={identity}
        known={item.printing_details ?? undefined}
      />
      <Button
        title="Save changes"
        busy={update.isPending}
        onPress={() =>
          update.mutate(
            { item, patch: { variant, condition, printing_details: details } },
            { onSuccess: onDone },
          )
        }
      />
    </View>
  );
}

function AddCopies({ card, disabled }: { card: Card; disabled: boolean }) {
  const [variant, setVariant] = useState<Variant>(() => defaultVariant(card));
  const [condition, setCondition] = useState<Condition>('NM');
  const [details, setDetails] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const add = useAddToCollection();
  const owner = useOwnerLabel();

  return (
    <View style={styles.add}>
      <ThemedText variant="heading">Add copies</ThemedText>
      <Chips<Variant>
        label="Variant"
        options={VARIANTS.map((v) => ({ value: v, label: v }))}
        value={variant}
        onChange={setVariant}
      />
      <Chips<Condition>
        label="Condition"
        options={CONDITIONS.map((v) => ({ value: v, label: v }))}
        value={condition}
        onChange={setCondition}
      />
      <PrintingDetailsPicker
        value={details}
        onChange={setDetails}
        identity={{ cardId: card.id, lang: cardLang(card), variant }}
      />
      <View style={styles.ownedRow}>
        <ThemedText>Quantity</ThemedText>
        <QuantityStepper label="Copies to add" value={quantity} onChange={setQuantity} min={1} />
      </View>
      <Button
        title={`Add ${quantity} to ${owner ?? 'collection'}`}
        busy={add.isPending}
        disabled={disabled}
        onPress={() =>
          add.mutate(
            { card_id: card.id, variant, condition, quantity, printing_details: details },
            {
              onSuccess: () => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                  () => undefined,
                );
                setQuantity(1);
                setDetails([]);
              },
            },
          )
        }
      />
      <WishlistButton cardId={card.id} disabled={disabled} />
    </View>
  );
}

/** Picks a binder, then puts the card in it (see `useAddCardToBinder`). */
function AddToBinder({
  card,
  entries,
  disabled,
}: {
  card: Card;
  entries: CollectionItem[];
  disabled: boolean;
}) {
  const binders = useBinders();
  const add = useAddCardToBinder();
  const list = binders.data ? bindersOnly(binders.data) : [];
  if (binders.data && list.length === 0) return null;

  async function choose() {
    const binderIndex = await pick(
      'Add to which binder?',
      list.map((b) => `${b.name} (${binderKind(b).toLowerCase()})`),
    );
    const binder = binderIndex === null ? undefined : list[binderIndex];
    if (binder) await add.addCard(binder, card.id, entries);
  }

  return (
    <Button
      title={add.isSuccess ? 'Added — add to another binder' : 'Add to binder'}
      variant="secondary"
      busy={add.isPending || binders.isLoading}
      disabled={disabled}
      onPress={choose}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  image: { width: '65%', alignSelf: 'center' },
  imageFrame: { width: '100%', borderRadius: radius.md },
  heading: { gap: spacing.sm },
  photo: { gap: spacing.sm },
  photoNote: { textAlign: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  illustrator: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    minHeight: minTapTarget,
    alignSelf: 'flex-start',
  },
  tag: { borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs },
  panel: { padding: spacing.md, borderRadius: radius.lg - 2, borderWidth: 1, gap: spacing.sm + 4 },
  add: { gap: spacing.sm + 4 },
  trend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  trendValue: { fontSize: 30, lineHeight: 36 },
  trendSource: { textAlign: 'right' },
  priceTiles: { flexDirection: 'row', gap: spacing.sm },
  stacked: { flexDirection: 'column' },
  priceTile: { flex: 1, borderRadius: radius.sm + 2, padding: spacing.sm, gap: 2 },
  ownedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  ownedText: { flex: 1, gap: 2, minHeight: 44, justifyContent: 'center' },
  entry: { gap: spacing.sm },
  editor: { gap: spacing.sm + 4, paddingTop: spacing.xs, paddingBottom: spacing.sm },
  pressed: { opacity: 0.7 },
  variantLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
});
