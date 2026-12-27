import { router } from 'expo-router';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { radius, spacing, useColors } from '@/theme';
import type { CardImageFields } from '@/utils/images';
import { pick } from '@/utils/pick';

import { CardImage, frameForVariant } from './card-image';
import { Icon } from './icon';
import { ThemedText } from './themed-text';

type Props = {
  card: CardImageFields & { name: string };
  /** The line under the name: a price, a set, a variant. */
  detail?: string;
  /**
   * The card's finish, on a line of its own above `detail`: a tile three to a
   * row is too narrow for "Reverse Holo" and a price side by side.
   */
  finish?: string | null;
  /** What VoiceOver reads for `detail`, when that is not the same words. */
  detailLabel?: string;
  /** How many are owned. Shown as a badge from two up: one is the normal case. */
  quantity?: number;
  /** What `quantity` counts, for VoiceOver: "owned", or "wanted" on the wishlist. */
  quantityNoun?: string;
  /** Not owned, in a checklist or planned binder: faded, with a dashed outline and a mark. */
  missing?: boolean;
  /** The owned copy's variant, which decides whether the holo edge is drawn. */
  variant?: string | null;
  /** A collection entry whose own photo stands in when the card has no image. */
  photoItemId?: number | null;
  /**
   * Extra actions: an action sheet on long press, and the same actions in
   * VoiceOver's Actions rotor, so no gesture is the only way (WCAG 2.5.1).
   */
  actions?: TileAction[];
  /**
   * A tile in a grid, or a row with the name beside a small image: for a
   * grid of one column, at the accessibility text sizes (`useCardColumns`).
   */
  layout?: 'tile' | 'row';
  /**
   * Choosing cards to act on together: the tile becomes a checkbox, and a
   * tap toggles it rather than opening the card.
   */
  selection?: { selected: boolean; onToggle(): void };
};

export type TileAction = { name: string; label: string; destructive?: boolean; onAction(): void };

/** One card in a grid. Opens the card's detail screen. */
export function CardTile({
  card,
  detail,
  finish,
  detailLabel = detail,
  quantity = 0,
  quantityNoun = 'owned',
  missing = false,
  variant,
  photoItemId,
  actions = [],
  layout = 'tile',
  selection,
}: Props) {
  const colors = useColors();
  const href = { pathname: '/card/[id]', params: { id: card.id } } as const;
  const label = `${card.name}${quantity > 0 ? `, ${quantity} ${quantityNoun}` : missing ? ', missing' : ''}${finish ? `, ${finish}` : ''}${detailLabel ? `, ${detailLabel}` : ''}`;

  async function showActions() {
    const index = await pick(
      card.name,
      actions.map((a) => a.label),
      { destructive: actions.flatMap((a, i) => (a.destructive ? [i] : [])) },
    );
    if (index !== null) actions[index]?.onAction();
  }

  const image = (
    <CardImage
      card={card}
      size="small"
      style={layout === 'row' ? styles.rowImage : undefined}
      frame={missing ? 'missing' : frameForVariant(variant)}
      photoItemId={photoItemId}
    />
  );

  // Not expo-router's Link.Menu: its native preview wrapper hid every tile
  // in a list from VoiceOver (the simulator audit found binders empty).
  return (
    <Pressable
      accessibilityRole={selection ? 'checkbox' : 'button'}
      accessibilityLabel={label}
      accessibilityState={selection ? { checked: selection.selected } : undefined}
      accessibilityActions={
        selection ? undefined : actions.map(({ name, label: l }) => ({ name, label: l }))
      }
      onAccessibilityAction={(event: AccessibilityActionEvent) =>
        actions.find((a) => a.name === event.nativeEvent.actionName)?.onAction()
      }
      onPress={selection ? selection.onToggle : () => router.push(href)}
      onLongPress={!selection && actions.length ? showActions : undefined}
      style={({ pressed }) => [
        layout === 'row' ? styles.row : styles.tile,
        pressed && styles.pressed,
      ]}>
      {selection ? <Check selected={selection.selected} layout={layout} /> : null}
      {layout === 'row' ? (
        <>
          {image}
          {/* Beside the image rather than over it: at these sizes a mark
              would cover the card. Nothing is cut short; the row grows. */}
          <View style={styles.rowText}>
            <ThemedText variant="label">{card.name}</ThemedText>
            {finish ? (
              <ThemedText variant="caption" color="textSecondary">
                {finish}
              </ThemedText>
            ) : null}
            {detail ? (
              <ThemedText variant="figureSmall" color="textSecondary">
                {detail}
              </ThemedText>
            ) : null}
            {missing ? (
              <ThemedText variant="caption" color="textSecondary">
                Missing
              </ThemedText>
            ) : quantity > 1 ? (
              <ThemedText variant="figureSmall">×{quantity}</ThemedText>
            ) : null}
          </View>
        </>
      ) : (
        <>
          <View>
            {image}
            {missing ? (
              <View style={[styles.mark, { backgroundColor: colors.background }]}>
                <ThemedText
                  variant="caption"
                  color="textSecondary"
                  numberOfLines={1}
                  style={styles.markText}>
                  Missing
                </ThemedText>
              </View>
            ) : null}
            {quantity > 1 ? (
              <View
                style={[
                  styles.badge,
                  { backgroundColor: colors.background, borderColor: colors.outline },
                ]}>
                <ThemedText variant="figureSmall" style={styles.badgeText}>
                  ×{quantity}
                </ThemedText>
              </View>
            ) : null}
          </View>
          <ThemedText variant="label" numberOfLines={2} style={styles.name}>
            {card.name}
          </ThemedText>
          {finish ? (
            <ThemedText variant="caption" color="textSecondary" numberOfLines={2}>
              {finish}
            </ThemedText>
          ) : null}
          {detail ? (
            <ThemedText variant="figureSmall" color="textSecondary" numberOfLines={1}>
              {detail}
            </ThemedText>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

/** The chosen mark: a filled check in the accent, or an empty ring. */
function Check({ selected, layout }: { selected: boolean; layout: 'tile' | 'row' }) {
  const colors = useColors();
  return (
    <View
      pointerEvents="none"
      style={[
        layout === 'row' ? styles.checkRow : styles.check,
        { backgroundColor: colors.background, borderColor: colors.outline },
      ]}>
      <Icon
        name={selected ? 'checkmark.circle.fill' : 'circle'}
        size={24}
        color={selected ? 'accent' : 'textSecondary'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  check: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    zIndex: 1,
    borderRadius: 14,
    borderWidth: 1,
  },
  checkRow: { borderRadius: 14 },
  tile: { flex: 1, padding: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm },
  rowImage: { width: 64 },
  rowText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.7 },
  name: { marginTop: spacing.sm },
  mark: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs + 2,
  },
  markText: { fontSize: 11, lineHeight: 16 },
  badge: {
    position: 'absolute',
    bottom: -spacing.sm,
    right: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: spacing.xs + 2,
  },
  badgeText: { fontSize: 11, lineHeight: 16 },
});
