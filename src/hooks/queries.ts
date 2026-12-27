/**
 * Every server read and write the screens use, as TanStack Query hooks.
 *
 * Keys start with the session's opaque cacheId, so one account's cached data
 * is never shown to another, and the key says nothing about the server.
 * Query functions read the client through getClient() at call time rather
 * than capturing it (see SessionContextValue.getClient).
 */
import {
  onlineManager,
  QueryClientContext,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { useCallback, useContext, useSyncExternalStore } from 'react';

import { batchPollDelay } from '@/api/batch';
import { binderContents, type BinderContents } from '@/api/binders';
import { addDeckToCollection, deckContents, importDecklist, type DeckContents } from '@/api/decks';
import {
  addCardToPlannedBinder,
  addCollectionItemToBinder,
  createBinder,
  addDeckEntry,
  addToCollection,
  addToWishlist,
  createProducts,
  createScanJob,
  deleteBinder,
  deleteCollectionPhoto,
  deleteDeck,
  deleteProduct,
  deleteScanJob,
  dismissScanItem,
  getBinderCards,
  getBinders,
  getCard,
  getCollection,
  getDashboard,
  getDeck,
  getDecks,
  getHoloEffectsSetting,
  getPriceHistory,
  getPrintingDetailTags,
  getProducts,
  getProductTypes,
  getScanJob,
  getSetChecklist,
  getSets,
  getWishlist,
  listScanJobs,
  removeBinderEntry,
  removeFromCollection,
  removeDeckEntry,
  removeFromWishlist,
  renameDeck,
  resolveAndAddScan,
  retryScanItem,
  searchCards,
  setHoloEffectsSetting,
  updateBinder,
  updateBinderEntry,
  updateCollectionItem,
  updateDeckEntry,
  updateProduct,
  uploadCollectionPhoto,
  type BinderChanges,
  type NewBinder,
  type NewCollectionItem,
  type NewProduct,
  type ProductChanges,
} from '@/api/endpoints';
import { ApiError, ConflictError, NotFoundError, ValidationError } from '@/api/errors';
import { removalConflict } from '@/api/removal';
import type {
  BinderCards,
  CollectionItem,
  Deck,
  Product,
  ScanDestination,
  ScanItem,
  Variant,
  ScanJob,
  WishlistItem,
} from '@/api/schemas';
import { useSession } from '@/session/session';
import { openRemovalConflict } from '@/utils/removal-conflict';
import { bindersOnly } from '@/utils/binders';
import { forgetBatchPhotos, keepBatchPhotos, pruneBatchPhotos } from '@/utils/batch-photos';
import type { DeckLine } from '@/utils/decklist';
import { withEntryQuantity } from '@/utils/decks';
import {
  NO_SEARCH_FILTER,
  hasFilter,
  searchQuery,
  type SearchFilter,
} from '@/utils/search-filters';
import { showToast } from '@/utils/toast';

const SEARCH_PAGE_SIZE = 30;
/**
 * With a rarity, the phone drops upstream's near misses ("Ultra Rare" for
 * "Rare"), so a page shows fewer than it fetched. Bigger pages fill the
 * screen in one request more often.
 */
const RARITY_PAGE_SIZE = 60;

export function useKeys() {
  const { session, getClient } = useSession();
  const cacheId = session.status === 'signedIn' ? session.cacheId : null;
  return {
    enabled: cacheId !== null,
    cacheId,
    getClient,
    keys: {
      all: [cacheId] as const,
      dashboard: [cacheId, 'dashboard'] as const,
      collection: [cacheId, 'collection'] as const,
      card: (id: string) => [cacheId, 'card', id] as const,
      priceHistory: (id: string) => [cacheId, 'price-history', id] as const,
      search: (q: string, filters: object = {}) => [cacheId, 'search', q, filters] as const,
      searchAll: [cacheId, 'search'] as const,
      wishlist: [cacheId, 'wishlist'] as const,
      sets: [cacheId, 'sets'] as const,
      checklist: (setId: string) => [cacheId, 'checklist', setId] as const,
      checklistAll: [cacheId, 'checklist'] as const,
      binders: [cacheId, 'binders'] as const,
      binder: (id: number) => [cacheId, 'binder', id] as const,
      binderAll: [cacheId, 'binder'] as const,
      binderContents: [cacheId, 'binder-contents'] as const,
      decks: [cacheId, 'decks'] as const,
      deck: (id: number) => [cacheId, 'deck', id] as const,
      deckAll: [cacheId, 'deck'] as const,
      deckContents: [cacheId, 'deck-contents'] as const,
      printingDetails: [cacheId, 'printing-details'] as const,
      printingEffects: (cardId: string, lang: string, variant: string) =>
        [cacheId, 'printing-effects', cardId, lang, variant] as const,
      photoVersions: [cacheId, 'photo-versions'] as const,
      scanJobs: [cacheId, 'scan-jobs'] as const,
      scanJob: (id: number) => [cacheId, 'scan-job', id] as const,
      products: [cacheId, 'products'] as const,
      productTypes: [cacheId, 'product-types'] as const,
      holoEffects: [cacheId, 'setting', 'holo_effects_enabled'] as const,
      artists: (q: string) => [cacheId, 'artists', q] as const,
      artistsAll: [cacheId, 'artists'] as const,
      artist: (name: string, missingOnly: boolean) =>
        [cacheId, 'artist', name, missingOnly] as const,
      artistAll: [cacheId, 'artist'] as const,
    },
  };
}

export function useDashboard() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.dashboard,
    queryFn: () => getDashboard(getClient()),
    enabled,
  });
}

export function useCollection() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.collection,
    queryFn: () => getCollection(getClient()),
    enabled,
  });
}

/**
 * The collection only if it is already cached, never fetched for this: for
 * extras, like the rarities the catalogue search offers beyond its own list.
 */
export function useCachedCollection() {
  const { getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.collection,
    queryFn: () => getCollection(getClient()),
    enabled: false,
  }).data;
}

export function useCard(id: string) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.card(id),
    queryFn: () => getCard(getClient(), id),
    enabled: enabled && id.length > 0,
    // Catalogue data changes with the nightly price sync at most.
    staleTime: 60 * 60 * 1000,
  });
}

/** Every price upstream has recorded for the card, oldest first. */
export function usePriceHistory(id: string) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.priceHistory(id),
    queryFn: () => getPriceHistory(getClient(), id),
    enabled: enabled && id.length > 0,
    // A new point a day at most, from the nightly price sync.
    staleTime: 6 * 60 * 60 * 1000,
  });
}

/**
 * Catalogue search, a page at a time. `q` should already be debounced; a
 * filter on its own is enough to search, with no text.
 */
export function useCardSearch(q: string, filter: SearchFilter = NO_SEARCH_FILTER) {
  const { enabled, getClient, keys } = useKeys();
  const term = q.trim();
  const filters = searchQuery(filter);
  const pageSize = filter.rarity ? RARITY_PAGE_SIZE : SEARCH_PAGE_SIZE;
  return useInfiniteQuery({
    queryKey: keys.search(term, filters),
    queryFn: ({ pageParam }) =>
      searchCards(getClient(), { q: term, page: pageParam, pageSize, filters }),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page * last.page_size < last.total_count ? last.page + 1 : undefined,
    enabled: enabled && (term.length >= 2 || hasFilter(filter)),
    // Owned counts in results change as the collection does; keep them fresh
    // for a short while only, but do not refetch on every keystroke-return.
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

export function usePrintingDetailTags() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.printingDetails,
    queryFn: () => getPrintingDetailTags(getClient()),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}

/**
 * The wishlist, with its cards and prices. `staleTime` for a screen that only
 * needs to know what is on it; `enabled: false` to only observe.
 */
export function useWishlist(options: { staleTime?: number; enabled?: boolean } = {}) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.wishlist,
    queryFn: () => getWishlist(getClient()),
    enabled: enabled && options.enabled !== false,
    staleTime: options.staleTime,
  });
}

export function useSets() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.sets,
    queryFn: () => getSets(getClient()),
    enabled,
    // New sets arrive a few times a year; owned counts are refreshed by
    // invalidation whenever the collection changes.
    staleTime: 60 * 60 * 1000,
  });
}

export function useSetChecklist(setId: string) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.checklist(setId),
    queryFn: () => getSetChecklist(getClient(), setId),
    enabled: enabled && setId.length > 0,
    staleTime: 30 * 60 * 1000,
  });
}

export function useBinders() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.binders,
    queryFn: () => getBinders(getClient()),
    enabled,
  });
}

export function useBinderCards(id: number) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.binder(id),
    queryFn: () => getBinderCards(getClient(), id),
    enabled: enabled && Number.isInteger(id) && id > 0,
  });
}

/**
 * Every binder's cards, for a card's page to say which binders hold it.
 * Shared by every card, and read again only for binders whose counts have
 * changed since (see `binderContents`); each binder read also fills that
 * binder's own page. The binder list it reads is the Binders screen's.
 * `enabled: false` to only read what is cached, as Collection does until it
 * is asked for what is not in a binder or deck.
 */
export function useBinderContents(options: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.binderContents,
    queryFn: async () => {
      const list = await queryClient.fetchQuery({
        queryKey: keys.binders,
        queryFn: () => getBinders(getClient()),
        // Its counts say which binders changed, so it is read every time.
        staleTime: 0,
      });
      return binderContents(
        getClient(),
        bindersOnly(list),
        queryClient.getQueryData<BinderContents[]>(keys.binderContents),
        (id, cards) => queryClient.setQueryData(keys.binder(id), cards),
      );
    },
    enabled: enabled && options.enabled !== false,
    staleTime: 30 * 60 * 1000,
  });
}

/**
 * After the app changes a binder's cards: the list, the binder's page, and
 * the binder index, which reads this binder again whatever its counts say.
 */
function invalidateBinder(
  queryClient: ReturnType<typeof useQueryClient>,
  keys: ReturnType<typeof useKeys>['keys'],
  binderId: number,
) {
  queryClient.setQueryData<BinderContents[]>(keys.binderContents, (index) =>
    index?.filter((binder) => binder.id !== binderId),
  );
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.binders }),
    queryClient.invalidateQueries({ queryKey: keys.binder(binderId) }),
    queryClient.invalidateQueries({ queryKey: keys.binderContents }),
  ]);
}

/**
 * Refetches what a change to the collection affects. Only screens on show
 * refetch straight away; the rest are marked stale and refetch when opened.
 */
export function useInvalidateOwnership() {
  const queryClient = useQueryClient();
  const { keys } = useKeys();
  return () =>
    Promise.all(
      [
        keys.collection,
        keys.dashboard,
        keys.searchAll,
        keys.sets,
        keys.checklistAll,
        keys.artistsAll,
        keys.artistAll,
        keys.binders,
        keys.binderAll,
        keys.binderContents,
        keys.decks,
        keys.deckAll,
        keys.printingDetails,
        keys.products,
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

/** Accounts whose holo setting has been read since the app started. */
const holoSettingRead = new Set<string>();

/**
 * Whether this account has holo effects on (upstream's per-user
 * `holo_effects_enabled`, shared with the web UI). Read once per app launch
 * for each account used, with the startup data on Home; between reads the
 * persisted value stands. Off until known.
 *
 * `cachedOnly` for a card's page: it only looks at what Home read, and never
 * asks, even when that read failed.
 */
export function useHoloEffectsSetting({ cachedOnly = false } = {}): boolean {
  const { enabled, cacheId, getClient, keys } = useKeys();
  const query = useQuery({
    queryKey: keys.holoEffects,
    queryFn: async () => {
      const value = await getHoloEffectsSetting(getClient());
      if (cacheId) holoSettingRead.add(cacheId);
      return value;
    },
    enabled: enabled && !cachedOnly,
    // Stale until read this launch, so the mount on Home reads it once;
    // never stale after that, so focus, reconnects and card pages do not.
    staleTime: cacheId && holoSettingRead.has(cacheId) ? Infinity : 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return query.data ?? false;
}

/** Optimistic: the switch moves at once and goes back if the server says no. */
export function useSetHoloEffects() {
  const queryClient = useQueryClient();
  const { cacheId, getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (on: boolean) => setHoloEffectsSetting(getClient(), on),
    onMutate: async (on) => {
      await queryClient.cancelQueries({ queryKey: keys.holoEffects });
      const previous = queryClient.getQueryData<boolean>(keys.holoEffects);
      queryClient.setQueryData(keys.holoEffects, on);
      return { previous };
    },
    onError: (error, _on, context) => {
      queryClient.setQueryData(keys.holoEffects, context?.previous ?? false);
      reportFailure('Could not change the holo shimmer', error);
    },
    // What upstream stored; no read afterwards, which would cost a request.
    onSuccess: (stored) => {
      queryClient.setQueryData(keys.holoEffects, stored);
      if (cacheId) holoSettingRead.add(cacheId);
    },
  });
}

/** A success tap. Never allowed to fail the mutation it follows. */
export function succeeded() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function reportFailure(title: string, error: unknown) {
  showToast({
    kind: 'error',
    title,
    message: error instanceof ApiError ? error.message : 'Something went wrong. Try again.',
  });
}

/**
 * Sets how many copies an entry has; 0 removes it. Optimistic: the list
 * changes at once and goes back if the server says no.
 */
export function useSetQuantity() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const invalidate = useInvalidateOwnership();
  return useMutation({
    mutationFn: ({ item, quantity }: { item: CollectionItem; quantity: number }) =>
      quantity > 0
        ? updateCollectionItem(getClient(), item.id, { quantity })
        : removeFromCollection(getClient(), item.id),
    onMutate: async ({ item, quantity }) => {
      await queryClient.cancelQueries({ queryKey: keys.collection });
      const previous = queryClient.getQueryData<CollectionItem[]>(keys.collection);
      queryClient.setQueryData<CollectionItem[]>(keys.collection, (items) =>
        applyQuantity(items, item.id, quantity),
      );
      return { previous };
    },
    onError: (error, { item, quantity }, context) => {
      if (context?.previous) queryClient.setQueryData(keys.collection, context.previous);
      // Since 1.57.0, a copy in a binder, a Real Deck or a product is refused
      // with what holds it; the conflict sheet offers to free it first.
      const conflict = quantity === 0 ? removalConflict(error) : null;
      if (conflict) {
        openRemovalConflict({
          conflict,
          retry: () => removeFromCollection(getClient(), item.id),
        });
        return;
      }
      reportFailure('Could not update the quantity', error);
    },
    onSettled: invalidate,
  });
}

/** The collection with one entry's quantity changed, or the entry gone at 0. */
export function applyQuantity(
  items: CollectionItem[] | undefined,
  id: number,
  quantity: number,
): CollectionItem[] | undefined {
  if (!items) return items;
  return quantity > 0
    ? items.map((entry) => (entry.id === id ? { ...entry, quantity } : entry))
    : items.filter((entry) => entry.id !== id);
}

/** Changes a copy's variant, condition or printing details. Not optimistic: upstream may merge rows. */
export function useUpdateCopy() {
  const { getClient } = useKeys();
  const invalidate = useInvalidateOwnership();
  return useMutation({
    mutationFn: ({
      item,
      patch,
    }: {
      item: CollectionItem;
      patch: Parameters<typeof updateCollectionItem>[2];
    }) => updateCollectionItem(getClient(), item.id, patch),
    onSuccess: succeeded,
    onError: (error) => reportFailure('Could not change the copy', error),
    onSettled: invalidate,
  });
}

export function useAddToCollection() {
  const { getClient } = useKeys();
  const invalidate = useInvalidateOwnership();
  return useMutation({
    mutationFn: (item: NewCollectionItem) => addToCollection(getClient(), item),
    onError: (error) => reportFailure('Could not add the card', error),
    onSettled: invalidate,
  });
}

/** Adds a scanned card as its confirmed candidate, and marks the scan handled. */
export function useAddFromScan() {
  const { getClient } = useKeys();
  const invalidate = useInvalidateOwnership();
  return useMutation({
    mutationFn: ({
      jobId,
      itemId,
      add,
    }: {
      jobId: number;
      itemId: number;
      add: Parameters<typeof resolveAndAddScan>[3];
    }) => resolveAndAddScan(getClient(), jobId, itemId, add),
    onSuccess: succeeded,
    onError: (error) => reportFailure('Could not add the card', error),
    onSettled: invalidate,
  });
}

export function useAddToWishlist() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (cardId: string) => addToWishlist(getClient(), cardId),
    // The new entry goes into a cached wishlist at once, so it can be removed
    // again before the wishlist is read back.
    onSuccess: (item) => {
      succeeded();
      queryClient.setQueryData<WishlistItem[]>(keys.wishlist, (items) =>
        items ? [...items.filter((entry) => entry.id !== item.id), item] : items,
      );
    },
    onError: (error) => reportFailure('Could not add to the wishlist', error),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.wishlist }),
        queryClient.invalidateQueries({ queryKey: keys.searchAll }),
        queryClient.invalidateQueries({ queryKey: keys.checklistAll }),
        queryClient.invalidateQueries({ queryKey: keys.artistAll }),
      ]),
  });
}

/** Optimistic: the row goes at once and comes back if the server says no. */
export function useRemoveFromWishlist() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (item: WishlistItem) => removeFromWishlist(getClient(), item.id),
    onMutate: async (item) => {
      await queryClient.cancelQueries({ queryKey: keys.wishlist });
      const previous = queryClient.getQueryData<WishlistItem[]>(keys.wishlist);
      queryClient.setQueryData<WishlistItem[]>(keys.wishlist, (items) =>
        items?.filter((entry) => entry.id !== item.id),
      );
      return { previous };
    },
    onError: (error, _item, context) => {
      if (context?.previous) queryClient.setQueryData(keys.wishlist, context.previous);
      reportFailure('Could not remove it from the wishlist', error);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.wishlist }),
        queryClient.invalidateQueries({ queryKey: keys.searchAll }),
        queryClient.invalidateQueries({ queryKey: keys.checklistAll }),
        queryClient.invalidateQueries({ queryKey: keys.artistAll }),
      ]),
  });
}

/**
 * What to put in a binder. A collection binder takes one exact owned copy; a
 * planned binder takes the card itself, owned or not, in one finish or any.
 */
export type BinderAddition =
  | { binderId: number; collectionItemId: number }
  | { binderId: number; cardId: string; variant?: Variant | null };

export function useAddToBinder() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (addition: BinderAddition) =>
      'collectionItemId' in addition
        ? addCollectionItemToBinder(getClient(), addition.binderId, addition.collectionItemId)
        : addCardToPlannedBinder(getClient(), addition.binderId, addition.cardId, addition.variant),
    onSuccess: succeeded,
    onError: (error) => reportFailure('Could not add it to the binder', error),
    onSettled: (_data, _error, addition) => invalidateBinder(queryClient, keys, addition.binderId),
  });
}

/** Optimistic, like the wishlist. */
type PhotoVersions = Record<string, number>;

/**
 * When this account last changed a card's own photo, or 0: part of the
 * photo's cache key, so a replaced photo is fetched again rather than shown
 * from disk. Kept in the query cache (never fetched) and persisted with it.
 * Both forget after a week (gcTime and the persister's maxAge), as does
 * expo-image's disk cache, so an old copy is not left to come back.
 *
 * Read straight from the cache, not with useQuery: every card image asks,
 * and a tile rendered outside a QueryClientProvider (a test) gets 0.
 */
export function usePhotoVersion(cardId: string): number {
  const client = useContext(QueryClientContext);
  const { keys } = useKeys();
  const [cacheId] = keys.photoVersions;
  const subscribe = useCallback(
    (onChange: () => void) => client?.getQueryCache().subscribe(onChange) ?? (() => undefined),
    [client],
  );
  return useSyncExternalStore(
    subscribe,
    () => client?.getQueryData<PhotoVersions>([cacheId, 'photo-versions'])?.[cardId] ?? 0,
  );
}

/**
 * Sets or removes the owner's photo of a card, sent with one of its copies.
 * Upstream keeps one photo per card, so every copy shows it. Refreshes the
 * lists that show owner photos: the collection, Home and binders.
 */
export function useCardPhoto() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const changed = (cardId: string) => {
    queryClient.setQueryData<PhotoVersions>(keys.photoVersions, (versions) => ({
      ...versions,
      [cardId]: Date.now(),
    }));
    return Promise.all(
      [keys.collection, keys.dashboard, keys.binderAll].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
  const set = useMutation({
    mutationFn: ({ itemId, photo }: { itemId: number; cardId: string; photo: Blob }) =>
      uploadCollectionPhoto(getClient(), itemId, photo),
    onSuccess: (_, { cardId }) => {
      succeeded();
      return changed(cardId);
    },
    onError: (error) => reportFailure('Could not save the photo', error),
  });
  const remove = useMutation({
    mutationFn: ({ itemId }: { itemId: number; cardId: string }) =>
      deleteCollectionPhoto(getClient(), itemId),
    onSuccess: (_, { cardId }) => {
      succeeded();
      return changed(cardId);
    },
    onError: (error) => reportFailure('Could not remove the photo', error),
  });
  return { set, remove };
}

export function useRemoveFromBinder() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({ binderId, binderCardId }: { binderId: number; binderCardId: number }) =>
      removeBinderEntry(getClient(), binderId, binderCardId),
    onMutate: async ({ binderId, binderCardId }) => {
      await queryClient.cancelQueries({ queryKey: keys.binder(binderId) });
      const previous = queryClient.getQueryData<BinderCards>(keys.binder(binderId));
      queryClient.setQueryData<BinderCards>(keys.binder(binderId), (data) =>
        data
          ? { ...data, cards: data.cards.filter((c) => c.binder_card_id !== binderCardId) }
          : data,
      );
      return { previous };
    },
    onError: (error, { binderId }, context) => {
      if (context?.previous) queryClient.setQueryData(keys.binder(binderId), context.previous);
      reportFailure('Could not remove it from the binder', error);
    },
    onSettled: (_data, _error, { binderId }) => invalidateBinder(queryClient, keys, binderId),
  });
}

/**
 * Sets how many copies a binder entry holds; 0 takes it out. Optimistic, and
 * one at a time per binder, so quick changes land in order.
 */
export function useSetBinderEntryQuantity(binderId: number) {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    scope: { id: `binder-${binderId}` },
    mutationFn: ({ binderCardId, quantity }: { binderCardId: number; quantity: number }) =>
      quantity > 0
        ? updateBinderEntry(getClient(), binderId, binderCardId, quantity)
        : removeBinderEntry(getClient(), binderId, binderCardId),
    onMutate: async ({ binderCardId, quantity }) => {
      await queryClient.cancelQueries({ queryKey: keys.binder(binderId) });
      const previous = queryClient.getQueryData<BinderCards>(keys.binder(binderId));
      queryClient.setQueryData<BinderCards>(keys.binder(binderId), (data) =>
        data
          ? {
              ...data,
              cards: data.cards.flatMap((c) =>
                c.binder_card_id !== binderCardId
                  ? [c]
                  : quantity > 0
                    ? [{ ...c, required_quantity: quantity }]
                    : [],
              ),
            }
          : data,
      );
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(keys.binder(binderId), context.previous);
      if (error instanceof ConflictError) {
        showToast({
          kind: 'error',
          title: 'Not enough spare copies',
          message: 'A binder holds owned copies that are not already in another binder.',
        });
      } else {
        reportFailure('Could not change the binder', error);
      }
    },
    onSettled: () => invalidateBinder(queryClient, keys, binderId),
  });
}

/** Creates an empty binder; its page is filled from the result. */
export function useCreateBinder() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (binder: NewBinder) => createBinder(getClient(), binder),
    onSuccess: (binder) =>
      queryClient.setQueryData<BinderCards>(keys.binder(binder.id), {
        binder,
        cards: [],
        owned_count: 0,
        total_count: 0,
        missing_count: 0,
      }),
    onError: (error) => reportFailure('Could not create the binder', error),
    // An empty binder holds no card, so the index of which binders hold a
    // card stays as it is.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.binders }),
  });
}

/** Renames a binder or changes its colour. */
export function useUpdateBinder() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({ binderId, changes }: { binderId: number; changes: BinderChanges }) =>
      updateBinder(getClient(), binderId, changes),
    onSuccess: (binder) =>
      queryClient.setQueryData<BinderCards>(keys.binder(binder.id), (data) =>
        data ? { ...data, binder: { ...data.binder, ...binder } } : data,
      ),
    onError: (error) => reportFailure('Could not change the binder', error),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.binders }),
        queryClient.invalidateQueries({ queryKey: keys.binderContents }),
      ]),
  });
}

export function useDeleteBinder() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (binderId: number) => deleteBinder(getClient(), binderId),
    onSuccess: (_result, binderId) =>
      queryClient.removeQueries({ queryKey: keys.binder(binderId) }),
    onError: (error) => reportFailure('Could not delete the binder', error),
    onSettled: (_data, _error, binderId) => invalidateBinder(queryClient, keys, binderId),
  });
}

/** Whether the phone has a connection, as TanStack Query sees it (NetInfo-backed). */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );
}

/**
 * The scan inbox: jobs with photos still to review. `poll` keeps it fresh
 * every 10 s while any of them is still being read, for the screen that
 * lists them; elsewhere it refreshes only when stale or changed.
 */
export function useScanJobs({
  poll = false,
  subscribed = true,
}: {
  poll?: boolean;
  /** False while its screen is out of sight; coming back refetches it if stale. */
  subscribed?: boolean;
} = {}) {
  const { enabled, cacheId, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.scanJobs,
    queryFn: async () => {
      const jobs = await listScanJobs(getClient());
      if (cacheId)
        pruneBatchPhotos(
          cacheId,
          jobs.map((job) => job.id),
        );
      return jobs;
    },
    enabled,
    subscribed,
    staleTime: 60 * 1000,
    refetchInterval: (query) =>
      poll && query.state.data?.some((job) => (job.active ?? 0) > 0) ? 10_000 : false,
  });
}

/** Photos waiting for review across the inbox, for the Scan tab's count. */
export function reviewCount(jobs: readonly ScanJob[] | undefined): number {
  return (jobs ?? []).reduce((sum, job) => sum + (job.attention ?? 0), 0);
}

/**
 * One job with every item, polled while upstream is still reading: every
 * 3 s at first, easing to 10 s (see batchPollDelay). One poll covers the
 * whole batch.
 */
export function useScanJob(id: number) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.scanJob(id),
    queryFn: () => getScanJob(getClient(), id),
    enabled: enabled && Number.isInteger(id) && id > 0,
    staleTime: 15 * 1000,
    refetchInterval: (query) =>
      batchPollDelay(query.state.dataUpdateCount, query.state.data, Date.now()),
  });
}

/** Writes one item of a cached job, as a change upstream would. */
export function useUpdateScanItem() {
  const queryClient = useQueryClient();
  const { keys } = useKeys();
  return (jobId: number, itemId: number, change: (item: ScanItem) => ScanItem) =>
    queryClient.setQueryData<ScanJob>(keys.scanJob(jobId), (job) =>
      job?.items
        ? { ...job, items: job.items.map((item) => (item.id === itemId ? change(item) : item)) }
        : job,
    );
}

/**
 * After a batch's cards were filed: drops its binder or deck from the indexes
 * of which lists hold which cards, so each is read again. Upstream's
 * `updated_at` does not move when a scan is filed, so the deck index would
 * otherwise think nothing had changed. The rest is `useInvalidateOwnership`'s.
 */
export function useForgetFiled() {
  const queryClient = useQueryClient();
  const { keys } = useKeys();
  return (binderId: number) => {
    const others = (index: { id: number }[] | undefined) =>
      index?.filter((list) => list.id !== binderId);
    queryClient.setQueryData(keys.binderContents, others);
    queryClient.setQueryData(keys.deckContents, others);
    return queryClient.invalidateQueries({ queryKey: keys.deckContents });
  };
}

export interface NewBatch {
  photos: File[];
  /** Where its cards are to be filed, or null for the collection alone. */
  destination: ScanDestination | null;
}

/**
 * Sends a batch of photos as one job. The phone keeps its copies for the
 * review's thumbnails; upstream's are only fetched when one is opened.
 */
export function useStartBatch() {
  const queryClient = useQueryClient();
  const { cacheId, getClient, keys } = useKeys();
  return useMutation({
    mutationFn: async ({ photos, destination }: NewBatch) => {
      // The key and the binder go together, the same on every resend.
      const job = await createScanJob(getClient(), photos, { binderId: destination?.id ?? null });
      if (cacheId) await keepBatchPhotos(cacheId, job.id, photos);
      return job;
    },
    onError: (error, { destination }) => {
      if (destination && (error instanceof NotFoundError || error instanceof ValidationError)) {
        // Deleted, or changed into a planned list, since it was chosen.
        queryClient.invalidateQueries({ queryKey: keys.binders });
        showToast({
          kind: 'error',
          title: `Can’t file into ${destination.name}`,
          message: 'It is gone or has changed. Choose another, then scan again.',
        });
        return;
      }
      reportFailure('Could not send the photos', error);
    },
    onSuccess: (job, { destination }) => {
      if (destination && job.binder?.id !== destination.id) {
        showToast({
          kind: 'info',
          title: `Not filing into ${destination.name}`,
          message: 'The server did not take it. The cards will go to the collection only.',
        });
      }
      return queryClient.invalidateQueries({ queryKey: keys.scanJobs });
    },
  });
}

/** Skips a photo: marks it handled upstream without adding anything. */
export function useDismissScanItem() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const update = useUpdateScanItem();
  return useMutation({
    mutationFn: ({ jobId, itemId }: { jobId: number; itemId: number }) =>
      dismissScanItem(getClient(), jobId, itemId),
    onSuccess: (_item, { jobId, itemId }) =>
      update(jobId, itemId, (item) => ({ ...item, resolved: true, has_image: false })),
    onError: (error) => reportFailure('Could not skip the photo', error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.scanJobs }),
  });
}

/** Asks upstream to read a failed photo again; the job polls until it has. */
export function useRetryScanItem() {
  const { getClient } = useKeys();
  const update = useUpdateScanItem();
  return useMutation({
    mutationFn: ({ jobId, itemId }: { jobId: number; itemId: number }) =>
      retryScanItem(getClient(), jobId, itemId),
    onSuccess: (item, { jobId, itemId }) => update(jobId, itemId, (old) => ({ ...old, ...item })),
    onError: (error) => reportFailure('Could not try the photo again', error),
  });
}

/** Deletes a whole job, and its photos, upstream and on the phone. */
export function useDiscardScanJob() {
  const queryClient = useQueryClient();
  const { cacheId, getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (jobId: number) => deleteScanJob(getClient(), jobId),
    onSuccess: (_result, jobId) => {
      if (cacheId) forgetBatchPhotos(cacheId, jobId);
      queryClient.removeQueries({ queryKey: keys.scanJob(jobId) });
    },
    onError: (error) => reportFailure('Could not discard the scans', error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.scanJobs }),
  });
}

export function useDecks() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.decks,
    queryFn: () => getDecks(getClient()),
    enabled,
  });
}

export function useDeck(id: number) {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.deck(id),
    queryFn: () => getDeck(getClient(), id),
    enabled: enabled && Number.isInteger(id) && id > 0,
  });
}

/**
 * Every deck's cards, for a card's page to say which decks list it. Shared
 * by every card, and read again only for decks changed since (see
 * `deckContents`); each deck read also fills that deck's own page. Changes
 * to the collection leave it alone: they change what is owned, not which
 * cards a deck lists. `enabled: false` to only read what is cached.
 */
export function useDeckContents(options: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.deckContents,
    queryFn: () =>
      deckContents(
        getClient(),
        queryClient.getQueryData<DeckContents[]>(keys.deckContents),
        (deck) => queryClient.setQueryData(keys.deck(deck.id), deck),
      ),
    enabled: enabled && options.enabled !== false,
    staleTime: 30 * 60 * 1000,
  });
}

/** The CSV upstream's import reads, as a file FormData can send. */
function csvFile(csv: string): File {
  const file = new File(Paths.cache, 'deck-import.csv');
  file.create({ overwrite: true });
  file.write(csv);
  return file;
}

/**
 * Makes a planned deck from a pasted list: the preview the user confirms.
 * The catalogue language is the one the account's sets are in.
 */
export function useImportDecklist() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const sets = useSets();
  return useMutation({
    mutationFn: ({ name, cards }: { name: string; cards: readonly DeckLine[] }) =>
      importDecklist(getClient(), {
        name,
        cards,
        lang: sets.data?.[0]?.lang ?? 'en',
        toFile: csvFile,
      }),
    onSuccess: ({ deck }) => queryClient.setQueryData(keys.deck(deck.id), deck),
    onError: (error) => reportFailure('Could not read the deck list', error),
    onSettled: () => invalidateDecks(queryClient, keys),
  });
}

/** Adds a card to a deck: one the import could not find, or one added while editing. */
export function useAddDeckEntry() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({
      deckId,
      cardId,
      quantity,
      variant,
    }: {
      deckId: number;
      cardId: string;
      quantity: number;
      /** The finish a planned deck asks for; any, without it. */
      variant?: Variant | null;
    }) =>
      addDeckEntry(getClient(), deckId, {
        card_id: cardId,
        required_quantity: quantity,
        ...(variant ? { variant } : {}),
      }),
    onSuccess: (deck) => queryClient.setQueryData(keys.deck(deck.id), deck),
    onError: (error) =>
      error instanceof ConflictError
        ? showToast({
            kind: 'error',
            title: 'No spare copy',
            message:
              'A Real Deck needs an owned copy of the card that is not already in another deck.',
          })
        : reportFailure('Could not add the card to the deck', error),
    onSettled: () => invalidateDecks(queryClient, keys),
  });
}

/**
 * Sets how many copies a deck lists of one card; 0 takes the card out.
 * Optimistic, and one at a time per deck, so quick changes land in order.
 */
export function useSetDeckEntryQuantity(deckId: number) {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    scope: { id: `deck-${deckId}` },
    mutationFn: ({ entryId, quantity }: { entryId: number; quantity: number }) =>
      quantity > 0
        ? updateDeckEntry(getClient(), deckId, entryId, quantity)
        : removeDeckEntry(getClient(), deckId, entryId),
    onMutate: async ({ entryId, quantity }) => {
      await queryClient.cancelQueries({ queryKey: keys.deck(deckId) });
      const previous = queryClient.getQueryData<Deck>(keys.deck(deckId));
      if (previous) {
        queryClient.setQueryData(keys.deck(deckId), withEntryQuantity(previous, entryId, quantity));
      }
      return { previous };
    },
    onSuccess: (deck) => queryClient.setQueryData(keys.deck(deck.id), deck),
    onError: (error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(keys.deck(deckId), context.previous);
      if (error instanceof ConflictError) {
        showToast({
          kind: 'error',
          title: 'Not enough spare copies',
          message:
            'A Real Deck needs an owned copy for each card that is not already in another deck.',
        });
      } else {
        reportFailure('Could not change the deck', error);
      }
    },
    onSettled: () => invalidateDecks(queryClient, keys),
  });
}

export function useRenameDeck() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({ deckId, name }: { deckId: number; name: string }) =>
      renameDeck(getClient(), deckId, name),
    onSuccess: (deck) => queryClient.setQueryData(keys.deck(deck.id), deck),
    onError: (error) => reportFailure('Could not rename the deck', error),
    onSettled: () => invalidateDecks(queryClient, keys),
  });
}

/** Adds every copy of a planned deck to the collection and makes it a Real Deck. */
export function useAddDeckToCollection() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  const invalidate = useInvalidateOwnership();
  return useMutation({
    mutationFn: (deck: Deck) => addDeckToCollection(getClient(), deck),
    onSuccess: ({ deck }) => {
      succeeded();
      queryClient.setQueryData(keys.deck(deck.id), deck);
    },
    onError: (error) => reportFailure('Could not add the deck', error),
    onSettled: () =>
      Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: keys.deckContents })]),
  });
}

export function useDeleteDeck() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (deckId: number) => deleteDeck(getClient(), deckId),
    onSuccess: (_result, deckId) => queryClient.removeQueries({ queryKey: keys.deck(deckId) }),
    onError: (error) => reportFailure('Could not delete the deck', error),
    onSettled: () => invalidateDecks(queryClient, keys),
  });
}

/** After a deck is made, changed or deleted: the list, and which decks list which cards. */
function invalidateDecks(
  queryClient: ReturnType<typeof useQueryClient>,
  keys: ReturnType<typeof useKeys>['keys'],
) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.decks }),
    queryClient.invalidateQueries({ queryKey: keys.deckContents }),
  ]);
}

/**
 * Every sealed product, with its pulls and history. One request feeds the
 * list, the totals and each product's page.
 */
export function useProducts() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.products,
    queryFn: () => getProducts(getClient()),
    enabled,
  });
}

/** One product, from the list; nothing is fetched for it alone. */
export function useProduct(id: number) {
  const products = useProducts();
  return { ...products, data: products.data?.find((product) => product.id === id) };
}

/** Upstream's product types. A fixed list in practice, so read once a day. */
export function useProductTypes() {
  const { enabled, getClient, keys } = useKeys();
  return useQuery({
    queryKey: keys.productTypes,
    queryFn: () => getProductTypes(getClient()),
    enabled,
    staleTime: 24 * 60 * 60 * 1000,
  });
}

export function useAddProducts() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({ product, quantity }: { product: NewProduct; quantity: number }) =>
      createProducts(getClient(), product, quantity),
    onSuccess: (created) => {
      succeeded();
      queryClient.setQueryData<Product[]>(keys.products, (old) => [...(old ?? []), ...created]);
    },
    onError: (error) => reportFailure('Could not add the product', error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.products }),
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: ({ productId, changes }: { productId: number; changes: ProductChanges }) =>
      updateProduct(getClient(), productId, changes),
    onSuccess: (updated) => {
      succeeded();
      queryClient.setQueryData<Product[]>(keys.products, (old) =>
        old?.map((product) => (product.id === updated.id ? updated : product)),
      );
    },
    onError: (error) => reportFailure('Could not save the product', error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.products }),
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  const { getClient, keys } = useKeys();
  return useMutation({
    mutationFn: (productId: number) => deleteProduct(getClient(), productId),
    onSuccess: (_result, productId) =>
      queryClient.setQueryData<Product[]>(keys.products, (old) =>
        old?.filter((product) => product.id !== productId),
      ),
    onError: (error) => reportFailure('Could not delete the product', error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.products }),
  });
}
