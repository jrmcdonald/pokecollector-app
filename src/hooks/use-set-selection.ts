/**
 * Adds a set's chosen cards to the wishlist or a planned binder in one
 * request (upstream 1.65.0; see `src/api/set-selection.ts`).
 *
 * A server before 1.65.0 answers 404. That is remembered for a day, per
 * account, and Select is hidden from the checklist meanwhile, as the artist
 * pages are: one request finds out.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { getBinders } from '@/api/endpoints';
import { ConflictError } from '@/api/errors';
import { newIdempotencyKey } from '@/api/idempotency';
import {
  addSetSelection,
  describeBlockers,
  selectionBlockers,
  type SelectionTarget,
  type SetSelectionResult,
} from '@/api/set-selection';
import { isPlanned } from '@/utils/binders';
import { showToast } from '@/utils/toast';

import { reportFailure, succeeded, useKeys } from './queries';
import { useMarkFeatureMissing, useServerFeature } from './use-server-feature';

/** Whether this server is not known to lack set selection. Costs nothing. */
export const useSetSelectionAvailable = () => useServerFeature('set-selection');

export interface SetSelection {
  target: SelectionTarget;
  /** Where it went, for the message: "your wishlist", "Trade binder". */
  targetName: string;
  cardIds: readonly string[];
}

export function useSetSelection(setId: string, names: ReadonlyMap<string, string>) {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const markMissing = useMarkFeatureMissing('set-selection');
  return useMutation({
    // One key per tap, kept by the client across its resends.
    mutationFn: ({ target, cardIds }: SetSelection) =>
      addSetSelection(getClient(), setId, target, cardIds, newIdempotencyKey()),
    onSuccess: (result: SetSelectionResult, { targetName }) => {
      succeeded();
      showToast({
        kind: 'success',
        title: `Added ${result.added} to ${targetName}`,
        message:
          result.skipped > 0
            ? `${result.skipped} ${result.skipped === 1 ? 'was' : 'were'} already there.`
            : undefined,
      });
    },
    onError: (error) => {
      if (markMissing(error)) {
        showToast({
          kind: 'info',
          title: 'Not on this server yet',
          message: 'Adding several cards at once needs PokeCollector 1.65.0 or later.',
        });
        return;
      }
      const blockers = error instanceof ConflictError ? selectionBlockers(error.detail) : null;
      if (blockers) {
        showToast({
          kind: 'error',
          title: 'Could not add the cards',
          message: describeBlockers(blockers, names),
        });
        return;
      }
      reportFailure('Could not add the cards', error);
    },
    onSettled: () =>
      Promise.all(
        [
          keys.wishlist,
          keys.checklistAll,
          keys.searchAll,
          keys.artistAll,
          keys.binders,
          keys.binderAll,
          keys.binderContents,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
}

/**
 * The planned binders a selection can go to, read when "Add to…" is tapped
 * rather than with the checklist: from the cache when Binders has it.
 */
export function useLoadPlannedBinders() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return async () => {
    const binders = await queryClient.ensureQueryData({
      queryKey: keys.binders,
      queryFn: () => getBinders(getClient()),
    });
    return binders.filter(isPlanned);
  };
}
