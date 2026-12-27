import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import type { ScanDestination } from '@/api/schemas';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { minTapTarget, radius, spacing, useColors } from '@/theme';

/**
 * The binder or Real Deck a batch's cards are filed into as they are added:
 * "File into: None" until one is chosen. A pill over the camera, or with
 * `wide` a row above the button that sends the batch.
 */
export function FileInto({
  destination,
  wide = false,
  busy = false,
  disabled = false,
  onPress,
}: {
  destination: ScanDestination | null;
  wide?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const colors = useColors();
  const name = destination?.name ?? 'None';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`File into: ${name}`}
      accessibilityHint="Chooses a binder or Real Deck for the cards added from this batch"
      accessibilityState={{ disabled, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        wide && styles.wide,
        { backgroundColor: colors.surface, borderColor: colors.outline },
        (pressed || disabled) && styles.dim,
      ]}>
      <ThemedText variant="label" color="textSecondary">
        File into:
      </ThemedText>
      <View style={wide ? styles.fill : styles.shrink}>
        <ThemedText variant="label" numberOfLines={1}>
          {name}
        </ThemedText>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={colors.textSecondary} />
      ) : (
        <Icon name="chevron.up.chevron.down" size={12} color="textSecondary" />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  control: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: spacing.xs + 2,
    minHeight: minTapTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  wide: { alignSelf: 'stretch' },
  shrink: { flexShrink: 1 },
  fill: { flex: 1 },
  dim: { opacity: 0.6 },
});
