/**
 * Asking for one finish of a card in a planned binder or deck, and the same
 * card listed once per finish (upstream 1.67.1).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { BinderCards, Deck } from '@/api/schemas';
import BinderDetail from '@/app/binder/[id]';
import DeckDetail from '@/app/deck/[id]';

type HeaderItem = { label: string; accessibilityLabel?: string; onPress(): void };
jest.mock('expo-router', () => {
  const { Pressable: P, Text: T } = jest.requireActual('react-native');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => ({ id: '9' }),
    Stack: {
      Screen: ({ options }: { options: { unstable_headerRightItems?: () => HeaderItem[] } }) =>
        (options.unstable_headerRightItems?.() ?? []).map((item: HeaderItem) => (
          <P
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            onPress={item.onPress}>
            <T>{item.label}</T>
          </P>
        )),
    },
  };
});
jest.mock('@shopify/flash-list', () => {
  const { FlatList } = jest.requireActual('react-native');
  return { FlashList: FlatList };
});

const mockPick = jest.fn();
jest.mock('@/utils/pick', () => ({ pick: (...args: unknown[]) => mockPick(...args) }));

const mockRequest = jest.fn();
const mockHealth = jest.fn();
jest.mock('@/session/session', () => ({
  useSession: () => ({
    session: {
      status: 'signedIn',
      cacheId: 'acct',
      accounts: [],
      credentials: { username: 'ash' },
      client: { activeBaseUrl: 'https://pc.example.com', proxyHeaders: {}, sessionToken: 't' },
    },
    getClient: () => ({ request: mockRequest, requestAnonymous: mockHealth }),
  }),
}));

const CARD = { id: 'sv3pt5-006_en', name: 'Charizard ex', number: '006', set_id: 'mew' };
const PIKACHU = { id: 'sv1-063_en', name: 'Pikachu', number: '063', set_id: 'sv1' };
const FINISHES = ['Any finish', 'Normal', 'Holo', 'Reverse Holo', 'First Edition'];

let deck: Deck;
let binder: BinderCards;
let queryClient: QueryClient;
beforeEach(() => {
  jest.clearAllMocks();
  mockHealth.mockResolvedValue({ version: '1.67.1' });
  deck = {
    id: 9,
    name: 'Lost Box',
    binder_type: 'deck',
    entries: [
      { id: 71, card_id: CARD.id, variant: 'Holo', required_quantity: 1, shortage: 1, card: CARD },
      { id: 72, card_id: CARD.id, variant: null, required_quantity: 2, shortage: 0, card: CARD },
    ],
  };
  binder = {
    binder: { id: 9, name: '151 master set', binder_type: 'wishlist' },
    cards: [
      { ...CARD, binder_card_id: 81, variant: 'Reverse Holo', required_quantity: 1 },
      { ...CARD, binder_card_id: 82, variant: null, required_quantity: 1, owned: true },
    ],
  };
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  mockRequest.mockImplementation(async (path: string, options: { method?: string } = {}) => {
    if (path === '/api/decks/9' || path === '/api/decks/9/entries') return deck;
    if (path === '/api/binders/9/cards') return options.method ? { message: 'Added' } : binder;
    if (path.startsWith('/api/cards/search'))
      return { data: [PIKACHU], total_count: 1, page: 1, page_size: 30 };
    if (/entries\/\d+$/.test(path)) return path.includes('decks') ? deck : { message: 'ok' };
    return [];
  });
});
afterEach(() => queryClient.clear());

function withQueries(ui: ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>;
}

async function addPikachu(ui: ReactNode) {
  await render(withQueries(ui));
  await userEvent.press(await screen.findByRole('button', { name: /^Edit this/ }));
  await userEvent.press(screen.getByRole('button', { name: 'Add a card' }));
  await userEvent.type(screen.getByLabelText('Search the catalogue'), 'pikachu');
  await userEvent.press(await screen.findByRole('button', { name: /^Pikachu/ }));
}

const post = () => mockRequest.mock.calls.find(([, options]) => options?.method === 'POST')?.[1];

describe('adding to a planned deck', () => {
  it('asks which finish, any first, and sends the one chosen', async () => {
    mockPick.mockResolvedValueOnce(3);
    await addPikachu(<DeckDetail />);
    await waitFor(() =>
      expect(post()?.json).toEqual({
        card_id: PIKACHU.id,
        required_quantity: 1,
        variant: 'Reverse Holo',
      }),
    );
    expect(mockPick).toHaveBeenCalledWith('Which finish of Pikachu?', FINISHES);
  });

  it('sends no finish for any', async () => {
    mockPick.mockResolvedValueOnce(0);
    await addPikachu(<DeckDetail />);
    await waitFor(() =>
      expect(post()?.json).toEqual({ card_id: PIKACHU.id, required_quantity: 1 }),
    );
  });

  it('adds nothing when cancelled', async () => {
    mockPick.mockResolvedValueOnce(null);
    await addPikachu(<DeckDetail />);
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(post()).toBeUndefined();
  });

  it('does not ask on an older server, which would ignore the answer', async () => {
    mockHealth.mockResolvedValue({ version: '1.67.0' });
    await addPikachu(<DeckDetail />);
    await waitFor(() =>
      expect(post()?.json).toEqual({ card_id: PIKACHU.id, required_quantity: 1 }),
    );
    expect(mockPick).not.toHaveBeenCalled();
  });

  it('does not ask for a Real Deck, which takes any spare copy', async () => {
    deck = { ...deck, binder_type: 'physical_deck' };
    await addPikachu(<DeckDetail />);
    await waitFor(() => expect(post()).toBeDefined());
    expect(mockPick).not.toHaveBeenCalled();
    expect(mockHealth).not.toHaveBeenCalled();
  });
});

describe('adding to a planned binder', () => {
  it('sends the finish chosen', async () => {
    mockPick.mockResolvedValueOnce(2);
    await addPikachu(<BinderDetail />);
    await waitFor(() =>
      expect(post()?.query).toEqual({
        card_id: PIKACHU.id,
        required_quantity: 1,
        variant: 'Holo',
      }),
    );
  });

  it('sends none for any', async () => {
    mockPick.mockResolvedValueOnce(0);
    await addPikachu(<BinderDetail />);
    await waitFor(() =>
      expect(post()?.query).toEqual({ card_id: PIKACHU.id, required_quantity: 1 }),
    );
  });
});

describe('the same card in two finishes', () => {
  it('is two rows of a deck, each saying its finish', async () => {
    await render(withQueries(<DeckDetail />));
    expect(
      await screen.findByRole('button', {
        name: 'Charizard ex, MEW 006, Holo, 1 copy, 1 missing',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Charizard ex, MEW 006, Any finish, 2 copies' }),
    ).toBeTruthy();
  });

  it('changes only the row changed, in a deck', async () => {
    await render(withQueries(<DeckDetail />));
    await userEvent.press(await screen.findByRole('button', { name: 'Edit this deck' }));
    await userEvent.press(
      screen.getByRole('button', { name: 'Increase Charizard ex, Any finish' }),
    );
    expect(screen.getByLabelText('Charizard ex, Holo: 1')).toBeTruthy();
    await userEvent.press(screen.getByRole('button', { name: 'Done editing' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        '/api/decks/9/entries/72',
        expect.objectContaining({ json: { required_quantity: 3 } }),
      ),
    );
    expect(mockRequest.mock.calls.some(([path]) => path === '/api/decks/9/entries/71')).toBe(false);
  });

  it('keeps the price on a line of its own, so a long finish cannot cut it off', async () => {
    binder.cards = [{ ...binder.cards[0]!, price_market: 23.5 }];
    await render(withQueries(<BinderDetail />));
    expect(
      await screen.findByRole('button', { name: 'Charizard ex, missing, Reverse Holo, €23.50' }),
    ).toBeTruthy();
    expect(screen.getByText('Reverse Holo')).toBeTruthy();
    expect(screen.getByText('€23.50')).toBeTruthy();
  });

  it('changes only the row changed, in a binder', async () => {
    await render(withQueries(<BinderDetail />));
    expect(await screen.findByRole('button', { name: /Charizard ex.*Reverse Holo/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Charizard ex.*Any finish/ })).toBeTruthy();
    await userEvent.press(screen.getByRole('button', { name: 'Edit this binder' }));
    await userEvent.press(
      screen.getByRole('button', { name: 'Increase Charizard ex, Reverse Holo' }),
    );
    await userEvent.press(screen.getByRole('button', { name: 'Done editing' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('/api/binders/9/entries/81', {
        method: 'PUT',
        json: { required_quantity: 2 },
      }),
    );
  });
});
