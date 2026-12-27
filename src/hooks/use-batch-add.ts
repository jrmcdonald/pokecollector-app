/**
 * "Add all" for a batch: the chosen card for each photo, added one after
 * another by `runAddQueue`, with progress for the screen and a failure
 * message per photo. Leaving the screen stops it; whatever was not added
 * stays in the job to add later.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { defaultChoice, runAddQueue, type BatchChoice } from '@/api/batch';
import {
  addCollectionItemToBinder,
  addToCollection,
  dismissScanItem,
  resolveAndAddScan,
} from '@/api/endpoints';
import {
  ApiError,
  AuthError,
  ConflictError,
  NotFoundError,
  ProxyError,
  RateLimitError,
} from '@/api/errors';
import { ScanCancelled } from '@/api/scan';
import type { PokeCollectorClient } from '@/api/client';
import type { ScanDestination, ScanItem } from '@/api/schemas';
import {
  reportFailure,
  succeeded,
  useForgetFiled,
  useInvalidateOwnership,
  useKeys,
  useUpdateScanItem,
} from '@/hooks/queries';
import { filingOf, filingSummary, isDeckDestination, type Filing } from '@/utils/scan-filing';
import { showToast } from '@/utils/toast';

export interface BatchAddProgress {
  /** Cards finished (added, already handled or failed) this run. */
  done: number;
  total: number;
  /** Seconds the queue is waiting out a 429 for, while it is. */
  waitingS: number | null;
}

/**
 * Files copies added from a search pick, which skipped `resolve-and-add` and
 * so upstream's own filing: one more request, for these cards only. Throws
 * only what means the request changed nothing and the queue should wait or
 * stop; anything else is an outcome, since the card is in the collection.
 */
async function fileSearchPick(
  client: PokeCollectorClient,
  destination: ScanDestination,
  collectionItemId: number,
  quantity: number,
): Promise<Filing> {
  const filing = { name: destination.name, requested: quantity, filed: 0 };
  // The deck endpoint reserves any spare copy, not necessarily this one.
  if (isDeckDestination(destination)) return { ...filing, reason: 'search_pick' };
  try {
    await addCollectionItemToBinder(client, destination.id, collectionItemId, quantity);
    return { ...filing, filed: quantity, reason: null };
  } catch (error) {
    if (
      error instanceof RateLimitError ||
      error instanceof AuthError ||
      error instanceof ProxyError
    ) {
      throw error;
    }
    if (error instanceof ConflictError) return { ...filing, reason: 'no_unallocated_copies' };
    if (error instanceof NotFoundError) return { ...filing, reason: 'list_unavailable' };
    // It may have landed, and filing is not idempotent: never sent again.
    return { ...filing, reason: 'unknown' };
  }
}

/** `destination` is where the batch's cards are filed, as last seen on the job. */
export function useBatchAdd(jobId: number, destination: ScanDestination | null = null) {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const invalidateOwnership = useInvalidateOwnership();
  const forgetFiled = useForgetFiled();
  const updateItem = useUpdateScanItem();
  const [progress, setProgress] = useState<BatchAddProgress | null>(null);
  /** Photos added from this screen, to say "Added" rather than just "Done". */
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());
  /** What became of each added photo's copies, for a batch with a destination. */
  const [filings, setFilings] = useState<Readonly<Record<number, Filing>>>({});
  const [failures, setFailures] = useState<Readonly<Record<number, string>>>({});
  const abortRef = useRef<AbortController | null>(null);
  /**
   * Photos whose card, picked from search, is already in the collection but
   * whose dismissal has not gone through. Trying again only dismisses, so the
   * card is not added twice (plain collection adds are not idempotent), nor
   * filed twice once `filing` is known.
   */
  const inCollection = useRef(
    new Map<number, { collectionItemId: number; quantity: number; filing?: Filing }>(),
  );

  useEffect(() => () => abortRef.current?.abort(), []);

  const start = useCallback(
    async (items: readonly ScanItem[], choices: Readonly<Record<number, BatchChoice>>) => {
      if (abortRef.current || items.length === 0) return;
      const abort = new AbortController();
      abortRef.current = abort;
      // One client for the whole run, so every card lands in the account the
      // run started in, whatever happens to the active account meanwhile.
      const client = getClient();
      const byId = new Map(items.map((item) => [item.id, item]));
      setProgress({ done: 0, total: items.length, waitingS: null });
      setFailures((old) => {
        const next = { ...old };
        for (const item of items) delete next[item.id];
        return next;
      });

      const filed = new Map<number, Filing>();
      const noteFiling = (itemId: number, filing: Filing | null) => {
        if (!filing) return;
        filed.set(itemId, filing);
        if (!abort.signal.aborted) setFilings((old) => ({ ...old, [itemId]: filing }));
      };

      const addOne = async (itemId: number) => {
        const item = byId.get(itemId);
        if (!item) return;
        const { pick, ...details } = choices[itemId] ?? defaultChoice(item);
        if (!pick) return;
        if (pick.kind === 'candidate') {
          const answer = await resolveAndAddScan(client, jobId, itemId, {
            card_id: pick.match.id,
            confirmedCardId: pick.match.tcg_card_id,
            lang: pick.match.lang ?? item.recognized?.language ?? 'en',
            ...details,
          });
          noteFiling(itemId, filingOf(destination, answer.binder_allocation, details.quantity));
          return;
        }
        let copy = inCollection.current.get(itemId);
        if (!copy) {
          const entry = await addToCollection(client, { card_id: pick.card.id, ...details });
          copy = { collectionItemId: entry.id, quantity: details.quantity };
          inCollection.current.set(itemId, copy);
        }
        if (destination && !copy.filing) {
          copy.filing = await fileSearchPick(
            client,
            destination,
            copy.collectionItemId,
            copy.quantity,
          );
        }
        noteFiling(itemId, copy.filing ?? null);
        await dismissScanItem(client, jobId, itemId);
        inCollection.current.delete(itemId);
      };

      const finished = (itemId: number) => {
        updateItem(jobId, itemId, (item) => ({ ...item, resolved: true, has_image: false }));
        setProgress((p) => p && { ...p, done: p.done + 1, waitingS: null });
      };

      const result = await runAddQueue(
        items.map((item) => item.id),
        addOne,
        {
          signal: abort.signal,
          onEvent: (event) => {
            if (abort.signal.aborted) return;
            switch (event.type) {
              case 'added':
                finished(event.itemId);
                setAdded((old) => new Set(old).add(event.itemId));
                break;
              case 'handled':
                finished(event.itemId);
                break;
              case 'failed':
                setFailures((old) => ({ ...old, [event.itemId]: event.message }));
                setProgress((p) => p && { ...p, done: p.done + 1 });
                break;
              case 'waiting':
                setProgress((p) => p && { ...p, waitingS: event.seconds });
                break;
              case 'start':
                break;
            }
          },
        },
      );

      abortRef.current = null;
      // Refresh what the new cards change once, not once per card.
      if (result.added.length + result.handled.length > 0 || filed.size > 0) {
        if (destination) forgetFiled(destination.id);
        invalidateOwnership();
        queryClient.invalidateQueries({ queryKey: keys.scanJobs });
      }
      if (result.stopped instanceof ScanCancelled) return;
      setProgress(null);
      if (result.added.length > 0) succeeded();
      const unfiled = filingSummary([...filed.values()]);
      if (result.stopped) {
        const left = result.remaining.length;
        reportFailure(
          `${left} ${left === 1 ? 'card was' : 'cards were'} not added yet`,
          result.stopped instanceof ApiError
            ? new ApiError(`${result.stopped.message} Add all again to carry on.`)
            : result.stopped,
        );
      } else if (result.failed.length > 0) {
        showToast({
          kind: 'error',
          title: `${result.failed.length} could not be added`,
          message: ['They are marked in the list.', unfiled?.message].filter(Boolean).join(' '),
        });
      } else if (unfiled) {
        // Not an error: every card is in the collection.
        showToast({ kind: 'info', ...unfiled });
      }
    },
    [
      destination,
      forgetFiled,
      getClient,
      invalidateOwnership,
      jobId,
      keys.scanJobs,
      queryClient,
      updateItem,
    ],
  );

  return { start, progress, adding: progress !== null, added, filings, failures };
}
