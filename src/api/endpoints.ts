import type { PokeCollectorClient } from './client';
import { newIdempotencyKey } from './idempotency';
import { NotFoundError } from './errors';
import {
  ArtistChecklistSchema,
  ArtistIndexSchema,
  AuthModeSchema,
  BinderCardsSchema,
  BinderSchema,
  BindersSchema,
  BulkAddResultSchema,
  CardSchema,
  ChecklistSchema,
  CollectionItemSchema,
  CollectionSchema,
  DashboardSchema,
  DeckSchema,
  DecksSchema,
  ImportResultSchema,
  HealthSchema,
  PriceHistorySchema,
  PrintingDetailTagsSchema,
  PrintingEffectOptionsSchema,
  ProductSchema,
  ProductsSchema,
  ProductTypesSchema,
  ResolveAndAddSchema,
  ScanItemSchema,
  ScanJobListSchema,
  ScanJobSchema,
  SearchResponseSchema,
  SetsSchema,
  SettingSchema,
  UserSchema,
  WishlistItemSchema,
  WishlistSchema,
  settingFlag,
  type ArtistChecklist,
  type ArtistIndex,
  type AuthMode,
  type Binder,
  type BinderCards,
  type BulkAddResult,
  type Card,
  type CardSet,
  type Checklist,
  type ResolveAndAdd,
  type ScanItem,
  type ScanJob,
  type CollectionItem,
  type Condition,
  type Dashboard,
  type Deck,
  type ImportResult,
  type PricePoint,
  type PrintingDetailTag,
  type PrintingEffectOption,
  type Product,
  type Schemas,
  type SearchResponse,
  type User,
  type Variant,
  type WishlistItem,
} from './schemas';

export function getAuthMode(
  client: PokeCollectorClient,
  options: { timeoutMs?: number } = {},
): Promise<AuthMode> {
  return client.requestAnonymous('/api/auth/mode', { schema: AuthModeSchema, ...options });
}

export async function getMe(client: PokeCollectorClient): Promise<User> {
  const me = await client.request('/api/auth/me', { schema: UserSchema });
  client.rememberUser(me.id);
  return me;
}

export function getDashboard(client: PokeCollectorClient): Promise<Dashboard> {
  return client.request('/api/dashboard/', { schema: DashboardSchema });
}

/** The whole collection in one response; upstream does not paginate it. */
export function getCollection(client: PokeCollectorClient): Promise<CollectionItem[]> {
  return client.request('/api/collection/', { schema: CollectionSchema });
}

export function getCard(client: PokeCollectorClient, id: string): Promise<Card> {
  return client.request(`/api/cards/${encodeURIComponent(id)}`, { schema: CardSchema });
}

/** Every price upstream has recorded for the card, oldest first. */
export function getPriceHistory(client: PokeCollectorClient, id: string): Promise<PricePoint[]> {
  return client.request(`/api/cards/${encodeURIComponent(id)}/price-history`, {
    schema: PriceHistorySchema,
  });
}

export interface SearchParams {
  q: string;
  page: number;
  pageSize?: number;
  /** Upstream's own filters, each a substring match; see `utils/search-filters`. */
  filters?: { set_id?: string; rarity?: string; category?: string; type?: string };
}

export function searchCards(
  client: PokeCollectorClient,
  { q, page, pageSize = 30, filters }: SearchParams,
): Promise<SearchResponse> {
  return client.request('/api/cards/search', {
    schema: SearchResponseSchema,
    query: { q, page, page_size: pageSize, ...filters },
  });
}

export interface NewCollectionItem {
  card_id: string;
  quantity: number;
  variant: Variant;
  condition: Condition;
  /**
   * Printing details: custom names (a new one creates the tag upstream) and
   * at most one holo effect id (`@holo/cosmos`), never an effect's label.
   */
  printing_details?: string[];
}

/**
 * Adds copies. Upstream merges into an existing entry with the same card,
 * variant, condition and language, so this is also "add one more".
 */
export function addToCollection(
  client: PokeCollectorClient,
  item: NewCollectionItem,
  /** One per user action; a call is one action unless the caller says otherwise. */
  idempotencyKey: string = newIdempotencyKey(),
): Promise<CollectionItem> {
  return client.request('/api/collection/', {
    method: 'POST',
    json: item,
    schema: CollectionItemSchema,
    idempotencyKey,
  });
}

/** Quantity must stay at 1 or more; use removeFromCollection for 0. */
export function updateCollectionItem(
  client: PokeCollectorClient,
  id: number,
  patch: {
    quantity?: number;
    condition?: Condition;
    variant?: Variant;
    printing_details?: string[];
  },
): Promise<CollectionItem> {
  return client.request(`/api/collection/${id}`, {
    method: 'PUT',
    json: patch,
    schema: CollectionItemSchema,
  });
}

export function removeFromCollection(client: PokeCollectorClient, id: number): Promise<unknown> {
  return client.request(`/api/collection/${id}`, { method: 'DELETE' });
}

/** Adds to the wishlist; upstream adds to the quantity if the card is already there. */
export function addToWishlist(
  client: PokeCollectorClient,
  cardId: string,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<WishlistItem> {
  return client.request('/api/wishlist/', {
    method: 'POST',
    json: { card_id: cardId, quantity: 1 },
    schema: WishlistItemSchema,
    idempotencyKey,
  });
}

export function getWishlist(client: PokeCollectorClient): Promise<WishlistItem[]> {
  return client.request('/api/wishlist/', { schema: WishlistSchema });
}

export function removeFromWishlist(client: PokeCollectorClient, id: number): Promise<unknown> {
  return client.request(`/api/wishlist/${id}`, { method: 'DELETE' });
}

/** Every set in the account's catalogue language, newest first. */
export function getSets(client: PokeCollectorClient): Promise<CardSet[]> {
  return client.request('/api/sets/', { schema: SetsSchema });
}

/**
 * A set's cards with what this account owns of each. Upstream may fetch the
 * set from TCGdex the first time, so this can be slow once.
 */
export function getSetChecklist(client: PokeCollectorClient, setId: string): Promise<Checklist> {
  return client.request(`/api/sets/${encodeURIComponent(setId)}/checklist`, {
    schema: ChecklistSchema,
    timeoutMs: 60_000,
  });
}

/** The server's own version, "1.67.1"; null when it does not say. */
export async function getServerVersion(client: PokeCollectorClient): Promise<string | null> {
  const health = await client.requestAnonymous('/api/health', { schema: HealthSchema });
  return health.version ?? null;
}

/** Binders and decks together; the screens filter decks out. */
export function getBinders(client: PokeCollectorClient): Promise<Binder[]> {
  return client.request('/api/binders/', { schema: BindersSchema });
}

export function getBinderCards(
  client: PokeCollectorClient,
  binderId: number,
): Promise<BinderCards> {
  return client.request(`/api/binders/${binderId}/cards`, { schema: BinderCardsSchema });
}

/** Puts owned copies of one exact collection entry into a collection binder. */
export function addCollectionItemToBinder(
  client: PokeCollectorClient,
  binderId: number,
  collectionItemId: number,
  quantity = 1,
): Promise<unknown> {
  return client.request(`/api/binders/${binderId}/collection-items`, {
    method: 'POST',
    query: { collection_item_id: collectionItemId, quantity },
  });
}

/**
 * Plans a card in a planned ("wishlist") binder, owned or not. `variant` asks
 * for one finish (1.67.1); without it any will do.
 */
export function addCardToPlannedBinder(
  client: PokeCollectorClient,
  binderId: number,
  cardId: string,
  variant: Variant | null = null,
): Promise<unknown> {
  return client.request(`/api/binders/${binderId}/cards`, {
    method: 'POST',
    query: { card_id: cardId, required_quantity: 1, ...(variant ? { variant } : {}) },
  });
}

export function removeBinderEntry(
  client: PokeCollectorClient,
  binderId: number,
  binderCardId: number,
): Promise<unknown> {
  return client.request(`/api/binders/${binderId}/entries/${binderCardId}`, { method: 'DELETE' });
}

/**
 * Sets how many copies a binder entry holds (1–99). A collection binder's
 * entry is one exact owned copy, and upstream refuses (409) more than are
 * owned and not in another binder.
 */
export function updateBinderEntry(
  client: PokeCollectorClient,
  binderId: number,
  binderCardId: number,
  quantity: number,
): Promise<unknown> {
  return client.request(`/api/binders/${binderId}/entries/${binderCardId}`, {
    method: 'PUT',
    json: { required_quantity: quantity },
  });
}

/**
 * A new binder: a collection binder for owned copies, or a planned one
 * (upstream's "wishlist") for cards to collect. Decks are made elsewhere.
 */
export type NewBinder = Pick<Schemas['BinderCreate'], 'name' | 'color'> & {
  binder_type: 'collection' | 'wishlist';
};

/** Creates an empty binder and returns it, with its id. */
export function createBinder(client: PokeCollectorClient, binder: NewBinder): Promise<Binder> {
  return client.request('/api/binders/', { method: 'POST', json: binder, schema: BinderSchema });
}

/** The app changes a binder's name and colour; nothing in it reads the rest. */
export type BinderChanges = Pick<Schemas['BinderUpdate'], 'name' | 'color'>;

/** Upstream moves `updated_at`, which it does not for changes to a binder's cards. */
export function updateBinder(
  client: PokeCollectorClient,
  binderId: number,
  changes: BinderChanges,
): Promise<Binder> {
  return client.request(`/api/binders/${binderId}`, {
    method: 'PUT',
    json: changes,
    schema: BinderSchema,
  });
}

/** Deletes a binder. The copies in a collection binder stay in the collection. */
export function deleteBinder(client: PokeCollectorClient, binderId: number): Promise<unknown> {
  return client.request(`/api/binders/${binderId}`, { method: 'DELETE' });
}

/**
 * The owner's own photo of a card, shown when the catalogue has no picture.
 * Upstream keeps one per card per account, whichever copy it was sent with,
 * and re-encodes it as a JPEG without its metadata. Up to 12 MB; the app
 * sends a few hundred KB.
 */
export function uploadCollectionPhoto(
  client: PokeCollectorClient,
  itemId: number,
  photo: Blob,
): Promise<unknown> {
  const form = new FormData();
  form.append('file', photo);
  return client.request(`/api/collection/${itemId}/photo`, {
    method: 'POST',
    form,
    timeoutMs: 60_000,
  });
}

/** Removes the owner's photo of the copy's card. The copy stays. */
export function deleteCollectionPhoto(
  client: PokeCollectorClient,
  itemId: number,
): Promise<unknown> {
  return client.request(`/api/collection/${itemId}/photo`, { method: 'DELETE' });
}

/**
 * Uploads photos as one scan job and returns straight away; recognition runs
 * in the background upstream, one item per photo. Each photo is anything
 * FormData can send as a file: in the app, an expo-file-system File. Upstream
 * takes up to 50 photos and 200 MB in a job.
 */
export function createScanJob(
  client: PokeCollectorClient,
  photos: readonly Blob[],
  {
    binderId = null,
    idempotencyKey = newIdempotencyKey(),
  }: {
    /**
     * The collection binder or Real Deck to file the cards into (1.66.17).
     * Ignored by an older server: the job's `binder` says whether it took.
     */
    binderId?: number | null;
    /**
     * The same photos, for the same binder, sent again are the same job:
     * upstream keys it on both.
     */
    idempotencyKey?: string;
  } = {},
): Promise<ScanJob> {
  const form = new FormData();
  for (const photo of photos) form.append('files', photo);
  if (binderId !== null) form.append('binder_id', String(binderId));
  return client.request('/api/cards/recognize/jobs', {
    method: 'POST',
    form,
    schema: ScanJobSchema,
    idempotencyKey,
    // Photos over a slow uplink, through the tunnel: a minute for one, and
    // more for a batch, which upstream also re-encodes photo by photo.
    timeoutMs: Math.min(5 * 60_000, 60_000 + 6_000 * (photos.length - 1)),
  });
}

/** Jobs with anything still to review, newest first. No items, only counts. */
export async function listScanJobs(client: PokeCollectorClient): Promise<ScanJob[]> {
  return (await client.request('/api/cards/recognize/jobs', { schema: ScanJobListSchema })).jobs;
}

export function getScanJob(client: PokeCollectorClient, jobId: number): Promise<ScanJob> {
  return client.request(`/api/cards/recognize/jobs/${jobId}`, { schema: ScanJobSchema });
}

/**
 * Adds the confirmed candidate and marks the scan handled, atomically;
 * upstream makes a repeat of the same request a no-op rather than a second
 * copy.
 */
export function resolveAndAddScan(
  client: PokeCollectorClient,
  jobId: number,
  itemId: number,
  add: NewCollectionItem & { confirmedCardId: string; lang: string },
): Promise<ResolveAndAdd> {
  const { confirmedCardId, ...item } = add;
  return client.request(`/api/cards/recognize/jobs/${jobId}/items/${itemId}/resolve-and-add`, {
    method: 'POST',
    json: { ...item, confirmed_card_id: confirmedCardId },
    schema: ResolveAndAddSchema,
  });
}

/** Asks upstream to recognize a failed item again. */
export function retryScanItem(
  client: PokeCollectorClient,
  jobId: number,
  itemId: number,
): Promise<ScanItem> {
  return client.request(`/api/cards/recognize/jobs/${jobId}/items/${itemId}/retry`, {
    method: 'POST',
    schema: ScanItemSchema,
  });
}

/**
 * Marks one photo handled without adding anything, and deletes the photo
 * upstream: the web UI's "dismiss". Used for a skipped photo, and after a
 * photo's card was added from a search instead of from its candidates.
 */
export function dismissScanItem(
  client: PokeCollectorClient,
  jobId: number,
  itemId: number,
): Promise<ScanItem> {
  return client.request(`/api/cards/recognize/jobs/${jobId}/items/${itemId}/resolve`, {
    method: 'POST',
    json: {},
    schema: ScanItemSchema,
  });
}

/** Drops a job and its photos, when a scan or a whole batch is abandoned. */
export function deleteScanJob(client: PokeCollectorClient, jobId: number): Promise<unknown> {
  return client.request(`/api/cards/recognize/jobs/${jobId}`, { method: 'DELETE' });
}

/** The per-user setting that turns on holo effects, in the app and the web UI. */
export const HOLO_EFFECTS_SETTING = 'holo_effects_enabled';

/**
 * Whether this account has holo effects on. Upstream answers with its
 * default until the account sets it: `"true"` since 1.64.0, `"false"` from
 * 1.56.0 to 1.63.x. Before 1.56.0 the setting is unknown and the route is a
 * 404 until the app has written it once. Missing means off.
 */
export async function getHoloEffectsSetting(client: PokeCollectorClient): Promise<boolean> {
  try {
    const setting = await client.request(`/api/settings/${HOLO_EFFECTS_SETTING}`, {
      schema: SettingSchema,
    });
    return settingFlag(setting.value);
  } catch (error) {
    if (error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * Turns holo effects on or off for this account. Returns what upstream
 * stored, which it coerces to `"true"` or `"false"`.
 */
export async function setHoloEffectsSetting(
  client: PokeCollectorClient,
  enabled: boolean,
): Promise<boolean> {
  const setting = await client.request(`/api/settings/${HOLO_EFFECTS_SETTING}`, {
    method: 'POST',
    json: { value: enabled ? 'true' : 'false' },
    schema: SettingSchema,
  });
  return settingFlag(setting.value);
}

export function getPrintingDetailTags(client: PokeCollectorClient): Promise<PrintingDetailTag[]> {
  return client.request('/api/collection/printing-detail-tags', {
    schema: PrintingDetailTagsSchema,
  });
}

/**
 * The holo effects upstream has published for one card, language and
 * finish (1.66.0). 503 when the server cannot reach the effect catalogue;
 * 404 before 1.66.0.
 */
export function getPrintingEffectOptions(
  client: PokeCollectorClient,
  { cardId, lang, variant }: { cardId: string; lang: string; variant: string },
): Promise<PrintingEffectOption[]> {
  const query = new URLSearchParams({ card_id: cardId, lang, variant });
  return client.request(`/api/collection/printing-detail-options?${query}`, {
    schema: PrintingEffectOptionsSchema,
  });
}

/**
 * Adds many cards in one request. Upstream commits each on its own and
 * reports the ones that failed, so a bad card does not stop the rest.
 */
export function bulkAddToCollection(
  client: PokeCollectorClient,
  items: readonly (NewCollectionItem & { lang: string })[],
): Promise<BulkAddResult> {
  return client.request('/api/collection/bulk-add', {
    method: 'POST',
    json: { items },
    schema: BulkAddResultSchema,
    timeoutMs: 60_000,
  });
}

/** Every deck, planned and real, without their cards. */
export function getDecks(client: PokeCollectorClient): Promise<Deck[]> {
  return client.request('/api/decks/', { schema: DecksSchema });
}

/** A deck with its cards, and how many of each are owned. */
export function getDeck(client: PokeCollectorClient, deckId: number): Promise<Deck> {
  return client.request(`/api/decks/${deckId}`, { schema: DeckSchema });
}

/** Creates an empty planned deck. */
export function createDeck(
  client: PokeCollectorClient,
  deck: { name: string; target_size?: 20 | 40 | 60 },
): Promise<Deck> {
  return client.request('/api/decks/', {
    method: 'POST',
    json: { format: 'Casual', ...deck },
    schema: DeckSchema,
  });
}

/**
 * Fills a planned deck from a CSV of set codes and numbers (see
 * `deckCsv`). Upstream finds each card, fetching a set from TCGdex if it
 * has not yet, and writes nothing if any row fails. The file must be named
 * `*.csv`.
 */
export function importDeckCsv(
  client: PokeCollectorClient,
  deckId: number,
  file: Blob,
): Promise<ImportResult> {
  const form = new FormData();
  form.append('file', file);
  return client.request(`/api/binders/${deckId}/import-csv`, {
    method: 'POST',
    form,
    schema: ImportResultSchema,
    // Sets new to the server are fetched from TCGdex on the way.
    timeoutMs: 90_000,
  });
}

export function addDeckEntry(
  client: PokeCollectorClient,
  deckId: number,
  /** `variant` asks for one finish (1.67.1); without it any will do. */
  entry: { card_id: string; required_quantity: number; variant?: Variant },
): Promise<Deck> {
  return client.request(`/api/decks/${deckId}/entries`, {
    method: 'POST',
    json: entry,
    schema: DeckSchema,
  });
}

/** Renames a deck. Upstream moves `updated_at`, as for every deck edit. */
export function renameDeck(
  client: PokeCollectorClient,
  deckId: number,
  name: string,
): Promise<Deck> {
  return client.request(`/api/decks/${deckId}`, {
    method: 'PATCH',
    json: { name },
    schema: DeckSchema,
  });
}

/**
 * Sets how many copies a deck lists of a card (1–99). A Real Deck reserves
 * the extra copies, and upstream refuses (409) if not enough are spare.
 */
export function updateDeckEntry(
  client: PokeCollectorClient,
  deckId: number,
  entryId: number,
  quantity: number,
): Promise<Deck> {
  return client.request(`/api/decks/${deckId}/entries/${entryId}`, {
    method: 'PATCH',
    json: { required_quantity: quantity },
    schema: DeckSchema,
  });
}

/** Takes a card out of a deck; a Real Deck releases its copies. */
export function removeDeckEntry(
  client: PokeCollectorClient,
  deckId: number,
  entryId: number,
): Promise<Deck> {
  return client.request(`/api/decks/${deckId}/entries/${entryId}`, {
    method: 'DELETE',
    schema: DeckSchema,
  });
}

/**
 * Makes a planned deck a Real Deck, reserving an owned copy for every card.
 * Upstream refuses (409) unless every copy is owned and not in another deck.
 */
export function convertDeckToReal(client: PokeCollectorClient, deckId: number): Promise<Deck> {
  return client.request(`/api/decks/${deckId}/convert-to-real`, {
    method: 'POST',
    schema: DeckSchema,
  });
}

export function deleteDeck(client: PokeCollectorClient, deckId: number): Promise<unknown> {
  return client.request(`/api/decks/${deckId}`, { method: 'DELETE' });
}

/**
 * Every sealed product, with its pulls and history: enough for the list, the
 * totals and each product's page, so nothing else is fetched for them.
 */
export function getProducts(client: PokeCollectorClient): Promise<Product[]> {
  return client.request('/api/products/', { schema: ProductsSchema });
}

/** The product types upstream offers ("Booster Box", "Tin"…). */
export function getProductTypes(client: PokeCollectorClient): Promise<string[]> {
  return client.request('/api/products/types', { schema: ProductTypesSchema });
}

export type NewProduct = Schemas['ProductPurchaseCreate'];

/**
 * Logs a purchase. Several identical ones are one request to `batch`, which
 * makes a product for each, sharing a `batch_id`.
 */
export function createProducts(
  client: PokeCollectorClient,
  product: NewProduct,
  quantity: number,
): Promise<Product[]> {
  if (quantity <= 1) {
    return client
      .request('/api/products/', { method: 'POST', json: product, schema: ProductSchema })
      .then((created) => [created]);
  }
  return client.request('/api/products/batch', {
    method: 'POST',
    json: { ...product, quantity },
    schema: ProductsSchema,
  });
}

export type ProductChanges = Schemas['ProductPurchaseUpdate'];

/**
 * Changes a product. Upstream refuses (409) to mark a product with pulls or
 * history sealed, or to sell one sealed that has them.
 */
export function updateProduct(
  client: PokeCollectorClient,
  productId: number,
  changes: ProductChanges,
): Promise<Product> {
  return client.request(`/api/products/${productId}`, {
    method: 'PUT',
    json: changes,
    schema: ProductSchema,
  });
}

/** Upstream refuses (409) once a product has pulls or sales, so their history is kept. */
export function deleteProduct(client: PokeCollectorClient, productId: number): Promise<unknown> {
  return client.request(`/api/products/${productId}`, { method: 'DELETE' });
}

/** The artist directory's page size, upstream's default. */
export const ARTISTS_PAGE_SIZE = 50;
/** An artist checklist's page size, as the web UI asks. */
export const ARTIST_CHECKLIST_PAGE_SIZE = 60;

/**
 * Artists, most complete first (upstream 1.59.0). `q` is a case- and
 * accent-insensitive substring of the name; empty lists every artist.
 */
export function getArtists(
  client: PokeCollectorClient,
  { q, page }: { q: string; page: number },
): Promise<ArtistIndex> {
  return client.request('/api/cards/artists', {
    query: { q, sort_by: 'progress', page, page_size: ARTISTS_PAGE_SIZE },
    schema: ArtistIndexSchema,
  });
}

/**
 * One artist's cards, in release and number order (upstream 1.59.0). The
 * name matches exactly, as it was read from a card or the directory.
 * `missingOnly` is filtered upstream, so only missing cards are paged.
 */
export function getArtistChecklist(
  client: PokeCollectorClient,
  { artist, missingOnly, page }: { artist: string; missingOnly: boolean; page: number },
): Promise<ArtistChecklist> {
  return client.request('/api/cards/artist-checklist', {
    query: {
      artist,
      artist_match: 'exact',
      ownership: missingOnly ? 'missing' : undefined,
      page,
      page_size: ARTIST_CHECKLIST_PAGE_SIZE,
      sort_by: 'number',
    },
    schema: ArtistChecklistSchema,
    // A prolific artist is thousands of catalogue rows, grouped upstream.
    timeoutMs: 60_000,
  });
}
