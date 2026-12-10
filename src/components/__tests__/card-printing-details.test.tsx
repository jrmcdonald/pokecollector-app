/**
 * Printing details on a card's page against upstream 1.66.0, where a holo
 * effect is stored as an id (`@holo/cosmos`) and named by a label
 * ("Holo · Cosmos"). Upstream reads a label sent back as a new custom
 * detail, so a copy saved with its label would lose its effect without an
 * error. These follow an effect from the server, through the editor and
 * the add form, and back: shown by its label, always sent as its id.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { NotFoundError, ServerError } from '@/api/errors';
import type { Card, CollectionItem } from '@/api/schemas';
import CardDetail from '@/app/card/[id]';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ id: 'sv1-025_en' }),
  useIsFocused: () => true,
  Stack: { Screen: () => null },
}));

const mockRequest = jest.fn();
jest.mock('@/session/session', () => ({
  useSession: () => ({
    session: {
      status: 'signedIn',
      cacheId: 'acct',
      accounts: [],
      credentials: { username: 'ash' },
      client: { activeBaseUrl: 'https://pc.example.com', proxyHeaders: {}, sessionToken: 't' },
    },
    getClient: () => ({ request: mockRequest }),
  }),
}));

const CARD: Card = {
  id: 'sv1-025_en',
  name: 'Pikachu',
  number: '25',
  set_id: 'sv1',
  lang: 'en',
  rarity: 'Rare Holo',
  variants_holo: true,
  images_large: 'https://assets.example.com/sv1/025/high.webp',
};

const COSMOS = { id: 1, name: 'Holo · Cosmos', value: '@holo/cosmos', effect_key: 'cosmos' };
const STAMPED = { id: 2, name: 'Stamped', value: 'Stamped', effect_key: null };
const OPTIONS = [
  { key: 'cosmos', value: '@holo/cosmos', name: 'Holo · Cosmos', foil_profile: 'cosmos' },
  { key: 'striped', value: '@holo/striped', name: 'Holo · Striped', foil_profile: 'swholo' },
];

const copy = (details: CollectionItem['printing_details']): CollectionItem => ({
  id: 7,
  card_id: CARD.id,
  quantity: 1,
  variant: 'Holo',
  condition: 'NM',
  lang: 'en',
  printing_details: details,
  card: CARD,
});

let collection: CollectionItem[];
let tags: unknown[];
let options: () => Promise<unknown>;
let queryClient: QueryClient;

beforeEach(() => {
  collection = [copy([COSMOS, STAMPED])];
  tags = [COSMOS, STAMPED];
  options = async () => OPTIONS;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (init?.method === 'PUT' || init?.method === 'POST') return collection[0];
    if (path === `/api/cards/${CARD.id}`) return CARD;
    if (path === '/api/collection/') return collection;
    if (path === '/api/binders/' || path === '/api/decks/' || path === '/api/wishlist/') return [];
    if (path === '/api/collection/printing-detail-tags') return tags;
    if (path.startsWith('/api/collection/printing-detail-options?')) return options();
    if (path.endsWith('/price-history')) return [];
    throw new Error(`Unexpected request: ${path}`);
  });
});
afterEach(() => queryClient.clear());

async function open() {
  await render(
    <QueryClientProvider client={queryClient}>
      <CardDetail />
    </QueryClientProvider>,
  );
}

/** Opens the owned copy's editor. */
async function edit() {
  await fireEvent.press(await screen.findByRole('button', { name: /^Holo, NM/ }));
}

/** The first of several matches: the open editor's, which comes before the add form's. */
function first<T>(found: T[]): T {
  const [element] = found;
  if (element === undefined) throw new Error('Nothing found');
  return element;
}

const writes = (method: string) =>
  mockRequest.mock.calls.filter(([, init]) => init?.method === method);
const optionRequests = () =>
  mockRequest.mock.calls.filter(([path]) =>
    String(path).startsWith('/api/collection/printing-detail-options'),
  );

describe('Printing details on a card’s page', () => {
  it('shows an effect by its label', async () => {
    await open();
    expect(await screen.findByText(/NM · Holo · Cosmos · Stamped/)).toBeTruthy();
    expect(screen.queryByText(/@holo\//)).toBeNull();
  });

  it('sends an effect back as its id when another field is saved', async () => {
    await open();
    await edit();
    // The editor's chips come before the add form's.
    await fireEvent.press(first(screen.getAllByRole('radio', { name: 'LP' })));
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    const [[path, init]] = writes('PUT');
    expect(path).toBe('/api/collection/7');
    expect(init.json).toEqual({
      variant: 'Holo',
      condition: 'LP',
      printing_details: ['@holo/cosmos', 'Stamped'],
    });
  });

  it('drops the effect, and says so, when the variant changes', async () => {
    await open();
    await edit();
    await fireEvent.press(first(screen.getAllByRole('radio', { name: 'Normal' })));
    expect(
      await screen.findByText('Holo · Cosmos removed: it was for the Holo finish.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    const [[, init]] = writes('PUT');
    expect(init.json).toEqual({
      variant: 'Normal',
      condition: 'NM',
      printing_details: ['Stamped'],
    });
  });

  it('offers this card’s published effects, one at most, and adds by id', async () => {
    await open();
    const pickers = await screen.findAllByRole('button', { name: /^Printing details/ });
    // With no copy being edited, the only picker is the add form's.
    expect(pickers).toHaveLength(1);
    expect(optionRequests()).toHaveLength(0);
    await fireEvent.press(first(pickers));

    await fireEvent.press(
      await screen.findByRole('checkbox', { name: 'Holo · Striped, holo effect' }),
    );
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Holo · Cosmos, holo effect' }));
    expect(
      screen.getByRole('checkbox', { name: 'Holo · Striped, holo effect', checked: false }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Add 1 to/ }));

    const [[path, init]] = writes('POST');
    expect(path).toBe('/api/collection/');
    expect(init.json).toMatchObject({
      card_id: CARD.id,
      variant: 'Holo',
      printing_details: ['@holo/cosmos'],
    });
    expect(optionRequests()).toHaveLength(1);
    expect(optionRequests()[0][0]).toBe(
      '/api/collection/printing-detail-options?card_id=sv1-025_en&lang=en&variant=Holo',
    );
  });

  it('never offers an account’s effect tag the card does not have', async () => {
    options = async () => [OPTIONS[1]];
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: /^Printing details/ }));
    expect(
      await screen.findByRole('checkbox', { name: 'Holo · Striped, holo effect' }),
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Holo · Cosmos/ })).toBeNull();
    // A custom detail is offered on any card.
    expect(screen.getByRole('checkbox', { name: 'Stamped' })).toBeTruthy();
  });

  it('asks nothing for a Normal copy', async () => {
    await open();
    await fireEvent.press(first(await screen.findAllByRole('radio', { name: 'Normal' })));
    await fireEvent.press(await screen.findByRole('button', { name: /^Printing details/ }));
    expect(await screen.findByRole('checkbox', { name: 'Stamped' })).toBeTruthy();
    expect(screen.queryByText(/Holo effect/)).toBeNull();
    expect(optionRequests()).toHaveLength(0);
  });

  it('keeps a saved effect when the effects cannot be checked', async () => {
    options = async () => {
      throw new ServerError('Holo effects catalogue unavailable', 503);
    };
    await open();
    await edit();
    await fireEvent.press(first(screen.getAllByRole('button', { name: /^Printing details/ })));
    expect(await screen.findByText(/could not check which this card has/)).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'Holo · Cosmos, holo effect', checked: true }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(writes('PUT')[0][1].json.printing_details).toEqual(['@holo/cosmos', 'Stamped']);
  });

  it('stops asking a server before 1.66.0, which has no effects', async () => {
    options = async () => {
      throw new NotFoundError('Not Found', 404);
    };
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: /^Printing details/ }));
    await screen.findByRole('checkbox', { name: 'Stamped' });
    // Known missing for a day: no effects section, and no second request.
    await waitFor(() => expect(screen.queryByText(/Holo effect/)).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: /^Printing details/ }));
    await fireEvent.press(screen.getByRole('button', { name: /^Printing details/ }));
    expect(optionRequests()).toHaveLength(1);
  });

  it('sends a detail by name to a server before 1.66.0, which has no value', async () => {
    const old = { id: 3, name: 'Holo' };
    collection = [copy([old])];
    tags = [old];
    await open();
    await edit();
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(writes('PUT')[0][1].json.printing_details).toEqual(['Holo']);
  });
});
