import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { getBinders } from '@/api/endpoints';
import type { ScanDestination } from '@/api/schemas';
import { pick } from '@/utils/pick';
import { isDeckDestination, scanDestinations } from '@/utils/scan-filing';
import { showToast } from '@/utils/toast';

import { reportFailure, useKeys } from './queries';
import { useServerHas } from './use-server-version';

/**
 * Where the next batch's cards will be filed, for `FileInto`: nowhere unless
 * chosen, and nowhere again once the batch is sent, so a stack scanned later
 * does not follow the last one into a binder by accident.
 *
 * The list is read when the control is tapped, from the cache when Binders or
 * Decks has it. `null` where the server cannot file scans.
 */
export function useScanDestination({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient();
  const { cacheId, getClient, keys } = useKeys();
  const available = useServerHas('scan-filing', { enabled });
  const [chosen, setChosen] = useState<{ cacheId: string | null; to: ScanDestination } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // Another account's binder is no destination for this one's cards.
  const destination = available && chosen?.cacheId === cacheId ? chosen.to : null;

  async function choose() {
    if (busy) return;
    setBusy(true);
    try {
      const lists = scanDestinations(
        await queryClient.fetchQuery({
          queryKey: keys.binders,
          queryFn: () => getBinders(getClient()),
          staleTime: 5 * 60 * 1000,
          retry: false,
        }),
      );
      if (lists.length === 0) {
        showToast({
          kind: 'info',
          title: 'Nothing to file into',
          message: 'Scans can go into a collection binder or a Real Deck. Make one first.',
        });
        return;
      }
      const index = await pick('File into', [
        'None',
        ...lists.map((list) => (isDeckDestination(list) ? `${list.name} (Real Deck)` : list.name)),
      ]);
      if (index === null) return;
      const list = lists[index - 1];
      setChosen(
        list
          ? { cacheId, to: { id: list.id, name: list.name, binder_type: list.binder_type } }
          : null,
      );
    } catch (error) {
      reportFailure('Could not load your binders', error);
    } finally {
      setBusy(false);
    }
  }

  return { available, destination, choose, busy, clear: () => setChosen(null) };
}
