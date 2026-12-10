import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Pressable, StyleSheet, View } from 'react-native';

import { usePrintingDetailTags } from '@/hooks/queries';
import { usePrintingEffects } from '@/hooks/use-printing-effects';
import { minTapTarget, radius, spacing, useColors } from '@/theme';
import {
  detailLabel,
  detailLabels,
  detailValue,
  isEffect,
  newDetailName,
  sameDetail,
  sameIdentity,
  toggleDetail,
  withoutEffects,
  type DetailTag,
  type EffectIdentity,
} from '@/utils/printing-details';

import { Icon } from './icon';
import { ThemedText } from './themed-text';

/**
 * Pick any number of the account's printing details ("Stamped", "Error
 * print"), or add a new one, which PokeCollector creates when the copy is
 * saved. Custom names are compared without regard to case, as upstream does.
 *
 * `value` holds what is sent: custom names, and at most one holo effect id
 * (`@holo/cosmos`), shown by its label ("Holo · Cosmos"). The effects offered
 * are the ones upstream has published for `identity`'s card and finish,
 * asked for once the chips are opened; with no identity (no card chosen
 * yet) none are. When the card or finish changes, a chosen effect no longer
 * applies and upstream would refuse the copy, so it is dropped, and the
 * picker says so.
 *
 * Most copies have none, so the chips start folded away under one row that
 * says which are chosen; tapping it opens them.
 */
export function PrintingDetailsPicker({
  value,
  onChange,
  identity = null,
  known,
}: {
  value: string[];
  onChange(next: string[]): void;
  /** The card, language and finish effects are offered for. */
  identity?: EffectIdentity | null;
  /** The copy's saved details, for the labels of effects no longer offered. */
  known?: readonly DetailTag[];
}) {
  const colors = useColors();
  const tags = usePrintingDetailTags();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const effects = usePrintingEffects(identity, open);
  const labels = detailLabels(tags.data, known, effects.options);

  // Drop a chosen effect once the card or finish it was chosen for changes.
  const previous = useRef(identity);
  useEffect(() => {
    const before = previous.current;
    previous.current = identity;
    if (!before || !identity || sameIdentity(before, identity)) return;
    const dropped = value.filter(isEffect);
    if (dropped.length === 0) return;
    const names = dropped.map((v) => detailLabel(v, labels)).join(', ');
    const reason =
      before.variant !== identity.variant
        ? `it was for the ${before.variant} finish`
        : 'it was for another card';
    const message = `${names} removed: ${reason}.`;
    setNotice(message);
    AccessibilityInfo.announceForAccessibility(message);
    onChange(withoutEffects(value));
    // Only a change of identity drops anything; `value` and `labels` are read as they stand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity?.cardId, identity?.lang, identity?.variant]);

  const customs = (tags.data ?? []).map(detailValue).filter((v) => !isEffect(v));
  const extra = value.filter((v) => !isEffect(v) && !customs.some((k) => sameDetail(k, v)));
  const names = [...customs, ...extra];
  const offered = effects.options.map((o) => o.value);
  // A chosen effect stays on show, offered or not, so it can be taken off.
  const effectValues = [...offered, ...value.filter((v) => isEffect(v) && !offered.includes(v))];
  const isOn = (v: string) => value.some((chosen) => sameDetail(chosen, v));

  function toggle(v: string) {
    Haptics.selectionAsync().catch(() => undefined);
    setNotice(null);
    onChange(toggleDetail(value, v));
  }

  function addNew() {
    Alert.prompt('New printing detail', 'For example Stamped, Staff or Error print.', (text) => {
      const name = newDetailName(text);
      if (name && !isOn(name)) onChange([...value, name]);
    });
  }

  const chosen = value.length > 0 ? value.map((v) => detailLabel(v, labels)).join(', ') : 'None';

  function chip(v: string, effect: boolean) {
    const on = isOn(v);
    const label = detailLabel(v, labels);
    return (
      <Pressable
        key={v}
        accessibilityRole="checkbox"
        accessibilityLabel={effect ? `${label}, holo effect` : label}
        accessibilityState={{ checked: on }}
        onPress={() => toggle(v)}
        style={[
          styles.chip,
          effect && styles.effectChip,
          {
            backgroundColor: on ? colors.accent : colors.surface,
            borderColor: on ? colors.accent : colors.outline,
          },
        ]}>
        {effect ? <Icon name="sparkle" size={11} color={on ? 'onAccent' : 'accent'} /> : null}
        <ThemedText variant="label" style={{ color: on ? colors.onAccent : colors.text }}>
          {label}
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Printing details, ${chosen}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
        <ThemedText variant="label" color="textSecondary">
          Printing details
        </ThemedText>
        <View style={styles.summary}>
          <ThemedText variant="label" numberOfLines={1} style={styles.chosen}>
            {chosen}
          </ThemedText>
          <Icon name={open ? 'chevron.up' : 'chevron.down'} size={12} color="textSecondary" />
        </View>
      </Pressable>
      {notice ? (
        <ThemedText variant="caption" color="textSecondary">
          {notice}
        </ThemedText>
      ) : null}
      {open ? (
        <View style={styles.row}>
          {names.map((v) => chip(v, false))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a new printing detail"
            onPress={addNew}
            style={[styles.chip, styles.dashed, styles.newChip, { borderColor: colors.outline }]}>
            <Icon name="plus" size={12} color="textSecondary" weight="bold" />
            <ThemedText variant="label" color="textSecondary">
              New
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      {open && (effects.applies || effectValues.length > 0) ? (
        <View style={styles.effects}>
          <ThemedText variant="caption" color="textSecondary">
            {effects.loading
              ? 'Holo effect: checking this card…'
              : effects.failed
                ? 'Holo effect: could not check which this card has. A saved one is kept.'
                : effectValues.length > 0
                  ? 'Holo effect, one at most'
                  : 'Holo effect: none published for this card'}
          </ThemedText>
          {effectValues.length > 0 ? (
            <View style={styles.row}>{effectValues.map((v) => chip(v, true))}</View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs + 2 },
  toggle: {
    minHeight: minTapTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  summary: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  chosen: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: minTapTarget - 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm + 2,
    borderWidth: 1,
    justifyContent: 'center',
  },
  effectChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  effects: { gap: spacing.xs + 2 },
  dashed: { borderStyle: 'dashed' },
  newChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
