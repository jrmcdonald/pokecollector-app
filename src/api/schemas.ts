/**
 * Runtime checks for the fields the app reads.
 *
 * `generated.ts` is the full description of each endpoint, from upstream's
 * OpenAPI spec. Several endpoints return untyped dicts there (`/api/auth/me`
 * among them), and nothing stops upstream changing a field between releases,
 * so what the app actually depends on is checked here. Objects are loose on
 * purpose: new upstream fields must not break the app.
 */
import { z } from 'zod';

import type { components } from './generated';

export type Schemas = components['schemas'];

export const UserSchema = z.looseObject({
  id: z.number(),
  username: z.string(),
  role: z.string(),
  must_change_password: z.boolean().optional(),
  /** The Pokémon (1–151) picked as this account's avatar in the web UI. */
  avatar_id: z.number().nullish(),
});
export type User = z.infer<typeof UserSchema>;

export const TokenResponseSchema = z.looseObject({
  access_token: z.string().min(1),
  user: UserSchema,
});

/**
 * GET /api/health, behind the proxy but needing no login. `features` since
 * 1.58.0; before that only `status`, `service` and `version`.
 */
export const HealthSchema = z.looseObject({
  version: z.string().nullish(),
  features: z.array(z.unknown()).nullish(),
});
export type Health = z.infer<typeof HealthSchema>;

/** GET /api/auth/mode — answerable without a login, so it proves Access alone. */
export const AuthModeSchema = z.looseObject({
  multi_user: z.boolean(),
  locked: z.boolean().optional(),
  /**
   * 1.61.0's sign-in options (upstream's `AUTH_MODE`). `false` only when the
   * server allows single sign-on alone, which the app cannot use. Absent
   * before 1.61.0, when password login is all there is.
   */
  password_login_enabled: z.boolean().nullish(),
});
export type AuthMode = z.infer<typeof AuthModeSchema>;

// ---------------------------------------------------------------------------
// Cards, collection and dashboard. Checked against a live 1.51.0 server; the
// `nullish` fields are ones upstream sends as null, omits, or both.
// ---------------------------------------------------------------------------

const price = z.number().nullish();

/** A number, or null for anything else: for fields the app can do without. */
const lenientPrice = z
  .unknown()
  .transform((value) => (typeof value === 'number' && Number.isFinite(value) ? value : null))
  .optional();

export const SetRefSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  abbreviation: z.string().nullish(),
  lang: z.string().nullish(),
  /** The set size printed on its cards, the "198" of "057/198". */
  printed_total: z.number().nullish(),
});
export type SetRef = z.infer<typeof SetRefSchema>;

export const CardSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  set_id: z.string().nullish(),
  number: z.string().nullish(),
  rarity: z.string().nullish(),
  supertype: z.string().nullish(),
  types: z.array(z.string()).nullish(),
  hp: z.string().nullish(),
  artist: z.string().nullish(),
  images_small: z.string().nullish(),
  images_large: z.string().nullish(),
  /**
   * This account's own picture for a catalogue card (1.66.16): a path under
   * `/api/images/card-override/`, for this account only. Null without one, and
   * not on a binder's or deck's cards.
   */
  custom_image_proxy_url: z.string().nullish(),
  custom_image_url: z.string().nullish(),
  is_custom: z.boolean().nullish(),
  set_ref: SetRefSchema.nullish(),
  price_market: price,
  price_trend: price,
  price_low: price,
  price_avg1: price,
  price_avg7: price,
  price_avg30: price,
  price_market_holo: price,
  price_trend_holo: price,
  price_low_holo: price,
  price_avg30_holo: price,
  variants_normal: z.boolean().nullish(),
  variants_reverse: z.boolean().nullish(),
  variants_holo: z.boolean().nullish(),
  variants_first_edition: z.boolean().nullish(),
  /** The catalogue language, `en`, `de`, …; decides whether TCGplayer may value it. */
  lang: z.string().nullish(),
  /**
   * TCGplayer's market prices in dollars, and the USD→EUR rate upstream
   * saved with them (1.58.4). Only a fallback for a card Cardmarket has no
   * price for; see `priceQuote`. Read leniently: a value that is not a
   * number is no price, never a card that fails to load.
   */
  price_tcg_normal_market: lenientPrice,
  price_tcg_holo_market: lenientPrice,
  price_tcg_reverse_market: lenientPrice,
  price_tcg_first_edition_market: lenientPrice,
  price_tcg_usd_to_eur: lenientPrice,
  /** Whether a `de` card may be valued from TCGplayer: the server's setting. */
  tcgplayer_fallback_allowed: z
    .unknown()
    .transform((value) => value === true)
    .optional(),
  /**
   * TCGdex's Cardmarket product ids, each `{ product_id, variant, foil }`.
   * Unchecked rows: `cardmarketUrl` reads what it can and skips the rest.
   */
  cardmarket_products: z.array(z.unknown()).nullish(),
});
export type Card = z.infer<typeof CardSchema>;

/**
 * One day of a card's Cardmarket prices, as upstream's price sync recorded
 * it (`GET /api/cards/{id}/price-history`, oldest first). Days the sync
 * did not run are missing, and any price can be null.
 */
export const PricePointSchema = z.looseObject({
  date: z.string(),
  price_trend: price,
  price_market: price,
  price_low: price,
});
export type PricePoint = z.infer<typeof PricePointSchema>;

export const PriceHistorySchema = z.array(PricePointSchema);

/** A search result: a catalogue card plus what this account owns of it. */
export const SearchCardSchema = CardSchema.extend({
  owned: z.boolean().nullish(),
  owned_quantity: z.number().nullish(),
  wishlisted: z.boolean().nullish(),
});
export type SearchCard = z.infer<typeof SearchCardSchema>;

export const SearchResponseSchema = z.looseObject({
  data: z.array(SearchCardSchema),
  total_count: z.number(),
  page: z.number(),
  page_size: z.number(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

/** Upstream's CollectionVariant enum. */
export const VARIANTS = ['Normal', 'Holo', 'Reverse Holo', 'First Edition'] as const;
export type Variant = (typeof VARIANTS)[number];

/** Upstream's ALLOWED_CONDITIONS, best first. */
export const CONDITIONS = ['Mint', 'NM', 'LP', 'MP', 'HP'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CollectionItemSchema = z.looseObject({
  id: z.number(),
  card_id: z.string(),
  quantity: z.number(),
  // Strings rather than enums: an unknown value from a newer upstream must not
  // throw away the whole collection.
  condition: z.string(),
  variant: z.string().nullish(),
  lang: z.string().nullish(),
  added_at: z.string().nullish(),
  purchase_price: price,
  /** The owner has a photo of this entry: `GET /api/collection/{id}/photo`. */
  has_scan_photo: z.boolean().nullish(),
  /**
   * Since 1.66.0 an effect's `name` is only its label ("Holo · Cosmos"); its
   * id (`@holo/cosmos`) is `value`, which is what goes back. Before 1.66.0
   * neither `value` nor `effect_key` is sent, and the name is the id.
   */
  printing_details: z
    .array(
      z.looseObject({
        id: z.number(),
        name: z.string(),
        value: z.string().nullish(),
        effect_key: z.string().nullish(),
      }),
    )
    .nullish(),
  card: CardSchema.nullish(),
});
export type CollectionItem = z.infer<typeof CollectionItemSchema>;

export const CollectionSchema = z.array(CollectionItemSchema);

/** The account's own labels for a copy: "Stamped", "Error print", and so on. */
export const PrintingDetailTagSchema = z.looseObject({
  id: z.number(),
  /** The label. For a holo effect (1.66.0) not what is sent: see `value`. */
  name: z.string(),
  /** What a collection write takes: the name, or an effect's `@holo/…` id. Absent before 1.66.0. */
  value: z.string().nullish(),
  /** Set for a holo effect (`cosmos`), null for a custom detail. Absent before 1.66.0. */
  effect_key: z.string().nullish(),
  usage_count: z.number().nullish(),
});
export type PrintingDetailTag = z.infer<typeof PrintingDetailTagSchema>;

export const PrintingDetailTagsSchema = z.array(PrintingDetailTagSchema);

/**
 * A holo effect upstream has published for one card, language and finish
 * (`GET /api/collection/printing-detail-options`, 1.66.0).
 */
export const PrintingEffectOptionSchema = z.looseObject({
  key: z.string(),
  /** The id a collection write takes: `@holo/cosmos`. */
  value: z.string(),
  /** The label: "Holo · Cosmos". */
  name: z.string(),
  foil_profile: z.string().nullish(),
});
export type PrintingEffectOption = z.infer<typeof PrintingEffectOptionSchema>;

export const PrintingEffectOptionsSchema = z.array(PrintingEffectOptionSchema);

/**
 * One per-user setting, `GET`/`POST /api/settings/{key}`. Upstream stores
 * every value as a string; a flag is `"true"` or `"false"`.
 */
export const SettingSchema = z.looseObject({
  key: z.string(),
  value: z.unknown().optional(),
});
export type Setting = z.infer<typeof SettingSchema>;

/**
 * A flag setting as upstream's web UI reads it: on only for the string
 * `"true"`. Anything else, a missing setting included, is off.
 */
export function settingFlag(value: unknown): boolean {
  return value === 'true';
}

const DashboardCardSchema = z.looseObject({
  collection_item_id: z.number().nullish(),
  card_id: z.string(),
  name: z.string(),
  images_small: z.string().nullish(),
  images_large: z.string().nullish(),
  custom_image_proxy_url: z.string().nullish(),
  custom_image_url: z.string().nullish(),
  quantity: z.number().nullish(),
  variant: z.string().nullish(),
  added_at: z.string().nullish(),
  price_market: price,
  has_scan_photo: z.boolean().nullish(),
});
export type DashboardCard = z.infer<typeof DashboardCardSchema>;

export const DashboardSchema = z.looseObject({
  total_cards: z.number(),
  unique_cards: z.number(),
  total_value: z.number(),
  total_cost: z.number().nullish(),
  pnl: z.number().nullish(),
  total_sets: z.number().nullish(),
  owned_sets: z.number().nullish(),
  recent_additions: z.array(DashboardCardSchema),
  top_cards: z.array(DashboardCardSchema).nullish(),
  price_field: z.string().nullish(),
});
export type Dashboard = z.infer<typeof DashboardSchema>;

// ---------------------------------------------------------------------------
// Wishlist, sets and binders. Shapes follow upstream 1.51.0's routers
// (`api/wishlist.py`, `api/sets.py`, `api/binders.py`); the checklist and
// binder cards are untyped dicts in the spec.
// ---------------------------------------------------------------------------

export const WishlistItemSchema = z.looseObject({
  id: z.number(),
  card_id: z.string(),
  quantity: z.number(),
  created_at: z.string().nullish(),
  card: CardSchema.nullish(),
});
export type WishlistItem = z.infer<typeof WishlistItemSchema>;

export const WishlistSchema = z.array(WishlistItemSchema);

/** GET /api/sets/: every visible set, with how many of its cards this account owns. */
export const SetSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  series: z.string().nullish(),
  release_date: z.string().nullish(),
  total: z.number().nullish(),
  printed_total: z.number().nullish(),
  images_symbol: z.string().nullish(),
  images_logo: z.string().nullish(),
  abbreviation: z.string().nullish(),
  lang: z.string().nullish(),
  owned_count: z.number().nullish(),
});
export type CardSet = z.infer<typeof SetSchema>;

export const SetsSchema = z.array(SetSchema);

export const ChecklistCardSchema = CardSchema.extend({
  owned: z.boolean().nullish(),
  owned_quantity: z.number().nullish(),
  wishlisted: z.boolean().nullish(),
});
export type ChecklistCard = z.infer<typeof ChecklistCardSchema>;

/** GET /api/sets/{id}/checklist: every card in the set, owned or not, in number order. */
export const ChecklistSchema = z.looseObject({
  set: z.looseObject({
    id: z.string(),
    name: z.string(),
    total: z.number().nullish(),
  }),
  cards: z.array(ChecklistCardSchema),
  owned_count: z.number(),
  total_count: z.number(),
  progress: z.number().nullish(),
});
export type Checklist = z.infer<typeof ChecklistSchema>;

// ---------------------------------------------------------------------------
// Artists (upstream 1.59.0, `api/cards.py`: `artists_index` and
// `artist_checklist`). Untyped dicts in the spec; read loosely, so only what
// the screens use is required.
// ---------------------------------------------------------------------------

/** One of an artist's most valuable cards, for the directory's row. */
export const ArtistPreviewSchema = z.looseObject({
  id: z.string(),
  name: z.string().nullish(),
  images_small: z.string().nullish(),
  images_large: z.string().nullish(),
});

/**
 * An artist in GET /api/cards/artists: how many distinct cards (printings of
 * one card in several languages count once) and how many of them are owned.
 */
export const ArtistSummarySchema = z.looseObject({
  name: z.string(),
  total_count: z.number(),
  owned_count: z.number(),
  missing_count: z.number().nullish(),
  progress: z.number().nullish(),
  missing_value: z.number().nullish(),
  preview_cards: z.array(ArtistPreviewSchema).nullish(),
});
export type ArtistSummary = z.infer<typeof ArtistSummarySchema>;

export const ArtistIndexSchema = z.looseObject({
  artists: z.array(ArtistSummarySchema),
  total_count: z.number(),
  page: z.number(),
  page_size: z.number(),
});
export type ArtistIndex = z.infer<typeof ArtistIndexSchema>;

/**
 * A card in an artist's checklist: one per card, its printings folded in,
 * with ownership summed across them. `id` is the printing shown.
 */
export const ArtistChecklistCardSchema = ChecklistCardSchema.extend({
  set_name: z.string().nullish(),
});
export type ArtistChecklistCard = z.infer<typeof ArtistChecklistCardSchema>;

/**
 * GET /api/cards/artist-checklist. The counts describe all the artist's
 * cards; `list_count` is how many the ownership filter leaves, which is what
 * `page` and `page_size` page through.
 */
export const ArtistChecklistSchema = z.looseObject({
  artist_query: z.string().nullish(),
  total_count: z.number(),
  owned_count: z.number(),
  list_count: z.number(),
  progress: z.number().nullish(),
  missing_value: z.number().nullish(),
  page: z.number(),
  page_size: z.number(),
  cards: z.array(ArtistChecklistCardSchema),
});
export type ArtistChecklist = z.infer<typeof ArtistChecklistSchema>;

/**
 * Upstream's binder types. A "collection" binder holds exact collection
 * entries, so it only ever shows owned cards; a "wishlist" (planned) binder
 * lists cards to collect, owned or not. Decks share the endpoint and are
 * left out of the Binders screen.
 */
export const DECK_TYPES = ['deck', 'physical_deck'] as const;

export const BinderSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  description: z.string().nullish(),
  color: z.string().nullish(),
  binder_type: z.string().nullish(),
  card_count: z.number().nullish(),
  unique_card_count: z.number().nullish(),
  updated_at: z.string().nullish(),
});
export type Binder = z.infer<typeof BinderSchema>;

export const BindersSchema = z.array(BinderSchema);

export const BinderCardSchema = z.looseObject({
  /** The catalogue card's id. */
  id: z.string(),
  /** This entry's id in the binder, for removing it. */
  binder_card_id: z.number(),
  name: z.string(),
  set_id: z.string().nullish(),
  set_name: z.string().nullish(),
  number: z.string().nullish(),
  rarity: z.string().nullish(),
  images_small: z.string().nullish(),
  images_large: z.string().nullish(),
  price_market: price,
  owned: z.boolean().nullish(),
  required_quantity: z.number().nullish(),
  owned_quantity: z.number().nullish(),
  missing_quantity: z.number().nullish(),
  variant: z.string().nullish(),
  condition: z.string().nullish(),
  collection_item_id: z.number().nullish(),
  has_scan_photo: z.boolean().nullish(),
});
export type BinderCard = z.infer<typeof BinderCardSchema>;

export const BinderCardsSchema = z.looseObject({
  binder: BinderSchema,
  cards: z.array(BinderCardSchema),
  owned_count: z.number().nullish(),
  total_count: z.number().nullish(),
  missing_count: z.number().nullish(),
  binder_value: z.number().nullish(),
  current_value: z.number().nullish(),
  cost_to_complete: z.number().nullish(),
});
export type BinderCards = z.infer<typeof BinderCardsSchema>;

// ---------------------------------------------------------------------------
// Scanning. Upstream 1.51.0's `api/scan_jobs.py`; all untyped in the spec.
// ---------------------------------------------------------------------------

/** One candidate the scanner offers for a photo. */
export const ScanMatchSchema = z.looseObject({
  /** The catalogue card id, with its language: `sv1-025_en`. */
  id: z.string(),
  /** TCGdex's id without the language: `sv1-025`. What confirming names. */
  tcg_card_id: z.string(),
  name: z.string(),
  number: z.string().nullish(),
  rarity: z.string().nullish(),
  set_abbreviation: z.string().nullish(),
  image: z.string().nullish(),
  image_hd: z.string().nullish(),
  lang: z.string().nullish(),
});
export type ScanMatch = z.infer<typeof ScanMatchSchema>;

/** What the model read off the card, before matching. */
export const RecognizedSchema = z.looseObject({
  name: z.string().nullish(),
  name_en: z.string().nullish(),
  number_local: z.union([z.string(), z.number()]).nullish(),
  set_code: z.string().nullish(),
  language: z.string().nullish(),
});
export type Recognized = z.infer<typeof RecognizedSchema>;

export const SCAN_ITEM_STATUSES = ['pending', 'processing', 'retrying', 'done', 'failed'] as const;

export const ScanItemSchema = z.looseObject({
  id: z.number(),
  /** The photo's place in the upload, from 0. */
  position: z.number().nullish(),
  // A string, not an enum: a new upstream status must not break polling.
  status: z.string(),
  resolved: z.boolean(),
  error: z.string().nullish(),
  recognized: RecognizedSchema.nullish(),
  // Checked one by one in `candidatesOf`, so one odd candidate cannot hide
  // the rest.
  matches: z.array(z.unknown()).nullish(),
  next_attempt_at: z.string().nullish(),
  retry_reason: z.string().nullish(),
  /** Upstream still has the photo; resolving an item deletes it. */
  has_image: z.boolean().nullish(),
});
export type ScanItem = z.infer<typeof ScanItemSchema>;

/** The binder or Real Deck a batch's cards are filed into as they are added (1.66.17). */
export const ScanDestinationSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  binder_type: z.string().nullish(),
});
export type ScanDestination = z.infer<typeof ScanDestinationSchema>;

/**
 * A scan job and its progress counts (upstream's `job_progress`). Only the
 * single job's endpoint includes `items`; the list leaves them out.
 */
export const ScanJobSchema = z.looseObject({
  id: z.number(),
  status: z.string(),
  total: z.number().nullish(),
  /** Items done or failed. */
  processed: z.number().nullish(),
  /** Items still pending, processing or retrying. */
  active: z.number().nullish(),
  retrying: z.number().nullish(),
  /** Items done or failed and not yet resolved: what is waiting for review. */
  attention: z.number().nullish(),
  next_retry_at: z.string().nullish(),
  created_at: z.string().nullish(),
  expires_at: z.string().nullish(),
  /** Null with no destination, or once it is deleted; absent before 1.66.17. */
  binder: ScanDestinationSchema.nullish(),
  items: z.array(ScanItemSchema).nullish(),
});
export type ScanJob = z.infer<typeof ScanJobSchema>;

/** The scan inbox: jobs with anything unresolved, newest first, at most 50. */
export const ScanJobListSchema = z.looseObject({ jobs: z.array(ScanJobSchema) });

/**
 * How many of the copies just added went into the batch's binder or Real
 * Deck (1.66.17). `reason` is null when all did, else `partial`,
 * `no_unallocated_copies` or `list_unavailable`; a string, so a new one never
 * makes a card that was added look like a failure.
 */
export const BinderAllocationSchema = z.looseObject({
  binder_id: z.number().nullish(),
  binder_name: z.string().nullish(),
  requested: z.number().nullish(),
  allocated: z.number().nullish(),
  reason: z.string().nullish(),
});
export type BinderAllocation = z.infer<typeof BinderAllocationSchema>;

export const ResolveAndAddSchema = z.looseObject({
  item: z.looseObject({ id: z.number() }),
  collection_item: CollectionItemSchema,
  /** Null for a batch with no destination, or whose destination is deleted. */
  binder_allocation: BinderAllocationSchema.nullish(),
});
export type ResolveAndAdd = z.infer<typeof ResolveAndAddSchema>;

/** The usable candidates of a scanned item, best first as upstream ranks them. */
export function candidatesOf(item: Pick<ScanItem, 'matches'>): ScanMatch[] {
  return (item.matches ?? []).flatMap((m) => {
    const parsed = ScanMatchSchema.safeParse(m);
    return parsed.success ? [parsed.data] : [];
  });
}

// ---------------------------------------------------------------------------
// Decks and bulk adds. Upstream 1.51.0's `api/decks.py`, typed in the spec as
// DeckResponse; the binder CSV import is an untyped dict.
// ---------------------------------------------------------------------------

export const DeckEntrySchema = z.looseObject({
  id: z.number(),
  card_id: z.string(),
  /** The finish the deck asks for; null is any. Since 1.67.1 a card can be listed once for each. */
  variant: z.string().nullish(),
  required_quantity: z.number(),
  owned_quantity: z.number().nullish(),
  /** Copies the deck still needs that are not owned, or are reserved by another deck. */
  shortage: z.number().nullish(),
  card: CardSchema.nullish(),
});
export type DeckEntry = z.infer<typeof DeckEntrySchema>;

/**
 * A deck: `deck` is planned (a list of cards to collect), `physical_deck` a
 * Real Deck, which reserves owned copies. The list endpoint leaves out
 * `entries`.
 */
export const DeckSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  binder_type: z.string().nullish(),
  format: z.string().nullish(),
  target_size: z.number().nullish(),
  current_card_count: z.number().nullish(),
  missing_copy_count: z.number().nullish(),
  color: z.string().nullish(),
  updated_at: z.string().nullish(),
  entries: z.array(DeckEntrySchema).nullish(),
});
export type Deck = z.infer<typeof DeckSchema>;

export const DecksSchema = z.array(DeckSchema);

/** POST /api/binders/{id}/import-csv. All or nothing: any failed row writes nothing. */
export const ImportResultSchema = z.looseObject({
  added: z.number(),
  updated: z.number().nullish(),
  skipped: z.number().nullish(),
  failed: z.number(),
  errors: z.array(z.string()).nullish(),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;

/** POST /api/collection/bulk-add. Each item is committed on its own. */
export const BulkAddResultSchema = z.looseObject({
  added: z.number(),
  updated: z.number(),
  failed: z.number(),
  errors: z.array(z.string()).nullish(),
});
export type BulkAddResult = z.infer<typeof BulkAddResultSchema>;

// ---------------------------------------------------------------------------
// Sealed products. Upstream 1.51.0's `api/products.py`, typed in the spec as
// ProductPurchaseResponse; the types list is untyped. Amounts are euros, as
// upstream stores them (its web UI converts on entry).
// ---------------------------------------------------------------------------

/** What upstream offers at `GET /api/products/types`; used until that has loaded. */
export const PRODUCT_TYPES = [
  'Booster Pack',
  'Booster Box',
  'Elite Trainer Box',
  'Tin',
  'Bundle',
  'Collection Box',
  'Blister',
  'Other',
] as const;

/**
 * `review` is an old product whose state upstream cannot tell (a sale date
 * with no price). Kept a string, so a new state upstream adds reads as
 * unknown rather than failing the whole list.
 */
export const PRODUCT_STATUSES = ['sealed', 'opened', 'sold', 'review'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** A card pulled from a product: a link to an owned copy, and what became of it. */
export const ProductCardSchema = z.looseObject({
  id: z.number(),
  product_id: z.number(),
  card_id: z.string().nullish(),
  collection_item_id: z.number().nullish(),
  initial_quantity: z.number(),
  active_quantity: z.number(),
  sold_quantity: z.number(),
  variant: z.string().nullish(),
  condition: z.string().nullish(),
  live_value: z.number().nullish(),
  realized_gains: z.number().nullish(),
  card: CardSchema.nullish(),
});
export type ProductCard = z.infer<typeof ProductCardSchema>;

export const ProductSchema = z.looseObject({
  id: z.number(),
  product_name: z.string(),
  product_type: z.string().nullish(),
  purchase_price: z.number(),
  purchase_date: z.string(),
  lifecycle_status: z.string(),
  /** Typed in while sealed; null means "what I paid". */
  current_value: z.number().nullish(),
  sold_price: z.number().nullish(),
  sold_date: z.string().nullish(),
  /** Several bought together share one; upstream clears it when one is edited apart. */
  batch_id: z.string().nullish(),
  cardmarket_url: z.string().nullish(),
  image_url: z.string().nullish(),
  notes: z.string().nullish(),
  created_at: z.string().nullish(),
  /** The value upstream counts: see `value_source` for where it comes from. */
  computed_current_value: z.number().nullish(),
  /**
   * `manual_current`, `purchase_cost_fallback`, `manual_sold`,
   * `linked_cards` (pulls plus sales), `opened_unlinked` or `needs_review`
   * (no value yet), or `none`.
   */
  value_source: z.string().nullish(),
  pnl: z.number().nullish(),
  pnl_percent: z.number().nullish(),
  linked_live_value: z.number().nullish(),
  realized_gains: z.number().nullish(),
  linked_cards_count: z.number().nullish(),
  active_linked_cards_count: z.number().nullish(),
  sold_linked_cards_count: z.number().nullish(),
  product_cards: z.array(ProductCardSchema).nullish(),
});
export type Product = z.infer<typeof ProductSchema>;

export const ProductsSchema = z.array(ProductSchema);

export const ProductTypesSchema = z.array(z.string());
