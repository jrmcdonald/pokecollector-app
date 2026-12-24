/**
 * The fake server's answers, parsed with the app's own schemas: if the app
 * would reject them, the simulator tests would fail for the wrong reason.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  ArtistChecklistSchema,
  ArtistIndexSchema,
  AuthModeSchema,
  BinderCardsSchema,
  BindersSchema,
  CardSchema,
  ChecklistSchema,
  CollectionSchema,
  DashboardSchema,
  DeckSchema,
  DecksSchema,
  HealthSchema,
  PriceHistorySchema,
  PrintingDetailTagsSchema,
  PRODUCT_TYPES,
  ProductsSchema,
  ProductTypesSchema,
  ScanJobListSchema,
  ScanJobSchema,
  SearchResponseSchema,
  SetsSchema,
  TokenResponseSchema,
  UserSchema,
  WishlistSchema,
} from '../../../src/api/schemas';
import { batchProgress } from '../../../src/api/batch';
import { candidatesOf } from '../../../src/api/schemas';
import { bindersOnly } from '../../../src/utils/binders';
import {
  availableRanges,
  pointsInRange,
  priceSeries,
  summarize,
} from '../../../src/utils/price-history';
import { PASSWORD, USERNAME } from '../fixtures.ts';
import { createRouter, TOKEN, type Reply } from '../routes.ts';

const ORIGIN = 'https://localhost:8443';
const route = createRouter(ORIGIN);

function get(url: string, authorised = true) {
  return route({
    method: 'GET',
    url,
    headers: authorised ? { authorization: `Bearer ${TOKEN}` } : {},
    body: '',
  });
}

function json(reply: Reply): unknown {
  if (!('json' in reply)) throw new Error(`Expected JSON, got status ${reply.status}`);
  expect(reply.status).toBe(200);
  return reply.json;
}

describe('fake PokeCollector', () => {
  it('logs in with the fixture account only', () => {
    const login = (password: string) =>
      route({
        method: 'POST',
        url: '/api/auth/login',
        headers: {},
        body: new URLSearchParams({ username: USERNAME, password }).toString(),
      });
    expect(TokenResponseSchema.parse(json(login(PASSWORD))).access_token).toBe(TOKEN);
    expect(login('wrong').status).toBe(401);
    expect(get('/api/dashboard/', false).status).toBe(401);
    expect(AuthModeSchema.parse(json(get('/api/auth/mode', false))).multi_user).toBe(true);
  });

  it('says it is the version the app is pinned to', () => {
    const { version } = HealthSchema.parse(json(get('/api/health', false)));
    expect(existsSync(join(__dirname, `../../../openapi/pokecollector-${version}.json`))).toBe(
      true,
    );
  });

  it('answers every screen in shapes the app accepts', () => {
    UserSchema.parse(json(get('/api/auth/me')));
    const dashboard = DashboardSchema.parse(json(get('/api/dashboard/')));
    expect(dashboard.recent_additions.length).toBeGreaterThan(3);
    expect(dashboard.top_cards?.length).toBeGreaterThan(3);

    const collection = CollectionSchema.parse(json(get('/api/collection/')));
    expect(new Set(collection.map((i) => i.id)).size).toBe(collection.length);
    expect(collection.some((i) => i.variant === 'Holo')).toBe(true);
    expect(collection.some((i) => i.quantity > 1)).toBe(true);

    PrintingDetailTagsSchema.parse(json(get('/api/collection/printing-detail-tags')));
    const wishlist = WishlistSchema.parse(json(get('/api/wishlist/')));
    expect(wishlist.some((i) => !i.card?.price_trend)).toBe(true);

    const sets = SetsSchema.parse(json(get('/api/sets/')));
    for (const set of sets) ChecklistSchema.parse(json(get(`/api/sets/${set.id}/checklist`)));
    expect(sets.some((s) => !s.owned_count)).toBe(true);

    const binders = bindersOnly(BindersSchema.parse(json(get('/api/binders/'))));
    expect(binders.map((b) => b.binder_type).sort()).toEqual(['collection', 'wishlist']);
    for (const binder of binders) {
      const cards = BinderCardsSchema.parse(json(get(`/api/binders/${binder.id}/cards`)));
      expect(cards.cards.length).toBeGreaterThan(0);
    }

    const search = SearchResponseSchema.parse(
      json(get('/api/cards/search?q=pika&page=1&page_size=30')),
    );
    expect(search.data.map((c) => c.name)).toContain('Pikachu');
    const card = CardSchema.parse(json(get(`/api/cards/${encodeURIComponent('sv1-063_en')}`)));
    expect(card.name).toBe('Pikachu');
  });

  it('serves personal artwork to its owner only', () => {
    const items = CollectionSchema.parse(json(get('/api/collection/')));
    const own = items.find((i) => i.card?.custom_image_proxy_url)?.card;
    expect(own?.images_small ?? own?.images_large).toBeNull();
    const url = own?.custom_image_proxy_url ?? '';
    expect(get(url)).toHaveProperty('png');
    expect(get(url, false).status).toBe(401);
  });

  it('has artists, one partly owned, with a checklist that pages missing cards', () => {
    const index = ArtistIndexSchema.parse(
      json(get('/api/cards/artists?sort_by=progress&page=1&page_size=50')),
    );
    expect(index.artists.map((a) => a.name)).toEqual(
      expect.arrayContaining(['Placeholder Studio', 'Sample Ink', 'Example Atelier']),
    );
    const sample = index.artists.find((a) => a.name === 'Sample Ink');
    expect(sample?.owned_count).toBeGreaterThan(0);
    expect(sample?.owned_count).toBeLessThan(sample?.total_count ?? 0);
    const all = ArtistChecklistSchema.parse(
      json(
        get(
          '/api/cards/artist-checklist?artist=Sample%20Ink&artist_match=exact&page=1&page_size=60',
        ),
      ),
    );
    const missing = ArtistChecklistSchema.parse(
      json(
        get(
          '/api/cards/artist-checklist?artist=Sample%20Ink&artist_match=exact&ownership=missing&page=1&page_size=60',
        ),
      ),
    );
    expect(missing.total_count).toBe(all.total_count);
    expect(missing.list_count).toBe(all.total_count - all.owned_count);
    expect(missing.cards.every((c) => !c.owned)).toBe(true);
    expect(
      ArtistIndexSchema.parse(json(get('/api/cards/artists?q=ink&page=1&page_size=50'))).artists,
    ).toHaveLength(1);
  });

  it('filters a search the way upstream does, each filter a substring', () => {
    const names = (query: string) =>
      SearchResponseSchema.parse(
        json(get(`/api/cards/search?${query}&page=1&page_size=30`)),
      ).data.map((c) => `${c.name} (${c.rarity})`);
    // "Ultra Rare" finds only Pikachu ex; "Rare" finds every rare, which
    // the app then narrows to plain Rares (here, none).
    expect(names('q=pika&rarity=Ultra%20Rare')).toEqual(['Pikachu ex (Ultra Rare)']);
    expect(names('q=pika&rarity=Rare')).toEqual(['Pikachu ex (Ultra Rare)']);
    // No text: a filter alone is a search.
    expect(names('set_id=sv5')).toEqual(['Koraidon ex (Double Rare)', 'Pikachu ex (Ultra Rare)']);
    // Without accents, as upstream compares them.
    expect(names('set_id=sv5&category=Pokemon')).toHaveLength(2);
    expect(names('set_id=sv5&category=Trainer')).toEqual([]);
  });

  it('has a batch of scans read to the end, with one photo of each kind', () => {
    const { jobs } = ScanJobListSchema.parse(json(get('/api/cards/recognize/jobs')));
    expect(jobs).toHaveLength(1);
    const job = ScanJobSchema.parse(json(get(`/api/cards/recognize/jobs/${jobs[0]?.id}`)));
    expect(job.binder?.name).toBe('Trade binder');
    // Nothing still being read: the review screenshot must not change with timing.
    expect(batchProgress(job)).toMatchObject({ reading: 0, ready: 3, unmatched: 1, failed: 1 });
    for (const item of job.items ?? []) {
      expect(candidatesOf(item)).toHaveLength(item.matches?.length ?? 0);
    }
    expect(get('/api/cards/recognize/jobs/999').status).toBe(404);
  });

  it('has a planned deck with cards missing and a Real Deck', () => {
    const decks = DecksSchema.parse(json(get('/api/decks/')));
    expect(decks.map((d) => d.binder_type)).toEqual(['deck', 'physical_deck']);
    expect(decks.every((d) => !d.entries)).toBe(true);
    const [planned, real] = decks.map((d) => DeckSchema.parse(json(get(`/api/decks/${d.id}`))));
    expect(planned?.entries?.some((e) => (e.shortage ?? 0) > 0)).toBe(true);
    // One card twice, told apart by its finish and the entry's own id.
    const charizard = planned?.entries?.filter((e) => e.card_id === 'sv3pt5-006_en') ?? [];
    expect(charizard.map((e) => e.variant)).toEqual(['Holo', null]);
    expect(new Set(planned?.entries?.map((e) => e.id)).size).toBe(planned?.entries?.length);
    expect(real?.missing_copy_count).toBe(0);
    expect(get('/api/decks/999').status).toBe(404);
  });

  it('has a sealed product in each state, with pulls on the opened one', () => {
    const products = ProductsSchema.parse(json(get('/api/products/')));
    expect(new Set(products.map((p) => p.lifecycle_status))).toEqual(
      new Set(['sealed', 'opened', 'sold']),
    );
    const collection = CollectionSchema.parse(json(get('/api/collection/')));
    const pulls = products.flatMap((p) => p.product_cards ?? []);
    expect(pulls.length).toBeGreaterThan(0);
    for (const pull of pulls) {
      expect(collection.some((item) => item.id === pull.collection_item_id)).toBe(true);
    }
    expect(ProductTypesSchema.parse(json(get('/api/products/types')))).toEqual([...PRODUCT_TYPES]);
  });

  it("has a year of price history ending on today's price, and decks for the card screen", () => {
    const history = PriceHistorySchema.parse(json(get('/api/cards/sv3pt5-006_en/price-history')));
    const series = priceSeries(history);
    expect(availableRanges(series)).toEqual(['1m', '3m', '1y', 'all']);
    const card = CardSchema.parse(json(get('/api/cards/sv3pt5-006_en')));
    expect(series[series.length - 1]?.price).toBe(card.price_trend);
    // The screenshots' story: up over three months, down over the last one.
    expect(summarize(pointsInRange(series, '3m'))?.change).toBeGreaterThan(0);
    expect(summarize(pointsInRange(series, '1m'))?.change).toBeLessThan(0);
    expect(get('/api/cards/nope/price-history').status).toBe(404);

    const decks = DecksSchema.parse(json(get('/api/decks/')));
    const listing = decks.filter((d) =>
      DeckSchema.parse(json(get(`/api/decks/${d.id}`))).entries?.some(
        (e) => e.card_id === 'sv3pt5-006_en',
      ),
    );
    expect(listing).toHaveLength(2);
    expect(decks.every((d) => !!d.updated_at)).toBe(true);
  });

  it('serves a placeholder for every card image it hands out', () => {
    const collection = CollectionSchema.parse(json(get('/api/collection/')));
    const url = collection[0]?.card?.images_small ?? '';
    expect(url.startsWith(`${ORIGIN}/images/cards/`)).toBe(true);
    const reply = get(url.slice(ORIGIN.length), false);
    expect('png' in reply && reply.png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(get('/api/pokedex/images/artwork/25.png', false).status).toBe(200);
  });

  it('refuses writes, so a test that starts writing fails clearly', () => {
    const reply = route({
      method: 'POST',
      url: '/api/wishlist/',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: '{}',
    });
    expect(reply.status).toBe(501);
  });
});
