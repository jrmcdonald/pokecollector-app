/**
 * Choosing a set's cards and adding them to the wishlist or a planned binder
 * in one request (upstream 1.65.0, #507), found the way VoiceOver finds
 * them: by role and accessible name.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ConflictError, NotFoundError } from '@/api/errors';
import SetChecklist from '@/app/set/[id]';
import { currentToast } from '@/utils/toast';

type HeaderItem = { label: string; accessibilityLabel?: string; onPress(): void };
jest.mock('expo-router', () => {
  const { Pressable: P, Text: T } = jest.requireActual('react-native');
  return {
    useLocalSearchParams: () => ({ id: 'sv3pt5_en' }),
    Stack: {
      Screen: ({ options }: { options: { unstable_headerRightItems?: () => HeaderItem[] } }) =>
        (options.unstable_headerRightItems?.() ?? []).map((item: HeaderItem) => (
          <P
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel ?? item.label}
            onPress={item.onPress}>
            <T>{item.label}</T>
          </P>
        )),
    },
  };
});

const mockPick = jest.fn();
jest.mock('@/utils/pick', () => ({ pick: (...args: unknown[]) => mockPick(...args) }));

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

// Every other card owned: Charmander, Charizard ex and Raticate are missing.
const NAMES = ['Bulbasaur', 'Charmander', 'Charmeleon', 'Charizard ex', 'Caterpie', 'Raticate'];
const cardId = (i: number) => `sv3pt5-${i + 1}_en`;
const CHECKLIST = {
  set: { id: 'sv3pt5_en', name: '151' },
  cards: NAMES.map((name, i) => ({
    id: cardId(i),
    name,
    number: String(i + 1).padStart(3, '0'),
    owned: i % 2 === 0,
    owned_quantity: i % 2 === 0 ? 1 : 0,
  })),
  owned_count: 3,
  total_count: NAMES.length,
};
const MISSING = [cardId(1), cardId(3), cardId(5)];
const BINDERS = [
  { id: 4, name: 'Trade binder', binder_type: 'collection', card_count: 0 },
  { id: 9, name: 'To collect', binder_type: 'wishlist', card_count: 0 },
];

type Init = { method?: string; json?: unknown; idempotencyKey?: string };
let selection: (init: Init) => Promise<unknown>;
let queryClient: QueryClient;
beforeEach(() => {
  mockPick.mockReset();
  mockRequest.mockReset();
  selection = async () => ({ added: 3, skipped: 0, added_card_ids: MISSING, binder_id: null });
  mockRequest.mockImplementation(async (path: string, init: Init = {}) => {
    if (path === '/api/sets/sv3pt5_en/checklist') return CHECKLIST;
    if (path === '/api/binders/') return BINDERS;
    if (path === '/api/sets/sv3pt5_en/selection' && init.method === 'POST') return selection(init);
    return [];
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => queryClient.clear());

async function open() {
  await render(
    <QueryClientProvider client={queryClient}>
      <SetChecklist />
    </QueryClientProvider>,
  );
  await screen.findByLabelText('Search this set');
}

const sent = () =>
  mockRequest.mock.calls.filter(([path]) => path === '/api/sets/sv3pt5_en/selection');

async function chooseMissing() {
  await fireEvent.press(
    await screen.findByRole('button', {
      name: 'Choose cards to add to the wishlist or a binder',
    }),
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Select missing' }));
  expect(screen.getByText('3 chosen')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: /^Charmander/, checked: true })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: /^Bulbasaur/, checked: false })).toBeTruthy();
}

it('adds the missing cards to the wishlist in one request', async () => {
  mockPick.mockResolvedValueOnce(0);
  await open();
  await chooseMissing();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to…' }));

  await waitFor(() => expect(sent()).toHaveLength(1));
  const [[, init]] = sent();
  expect(init.json).toEqual({ target: 'wishlist', items: MISSING.map((card_id) => ({ card_id })) });
  // A key, so the client may resend it safely.
  expect(init.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(mockPick).toHaveBeenCalledWith('Add 3 cards to', [
    'Wishlist',
    'To collect',
    'New planned binder…',
  ]);
  await waitFor(() => expect(currentToast()?.title).toBe('Added 3 to your wishlist'));
  // Done: back to the plain checklist.
  expect(screen.queryByText('3 chosen')).toBeNull();
});

it('adds to a planned binder, never offering a collection binder', async () => {
  mockPick.mockResolvedValueOnce(1);
  await open();
  await chooseMissing();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to…' }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]?.[1].json).toMatchObject({ target: 'binder', binder_id: 9 });
});

it('adds to a new planned binder', async () => {
  mockPick.mockResolvedValueOnce(2);
  jest
    .spyOn(Alert, 'prompt')
    .mockImplementationOnce((_title, _message, callback) =>
      (callback as (text: string) => void)('  Missing 151  '),
    );
  await open();
  await chooseMissing();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to…' }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]?.[1].json).toMatchObject({
    target: 'binder',
    new_binder: { name: 'Missing 151', binder_type: 'wishlist' },
  });
});

it('names the cards that blocked it, and keeps them chosen', async () => {
  mockPick.mockResolvedValueOnce(0);
  selection = async () => {
    throw new ConflictError('Nothing was added. Resolve the listed cards and try again.', 409, {
      changed: false,
      code: 'set_selection_blocked',
      message: 'Nothing was added. Resolve the listed cards and try again.',
      blockers: [{ card_id: cardId(3), reason: 'not_found_or_not_accessible' }],
    });
  };
  await open();
  await chooseMissing();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to…' }));
  await waitFor(() =>
    expect(currentToast()?.message).toBe(
      'Nothing was added: Charizard ex could not be added from this set.',
    ),
  );
  expect(screen.getByText('3 chosen')).toBeTruthy();
});

it('hides Select after a server before 1.65.0 answers 404', async () => {
  mockPick.mockResolvedValueOnce(0);
  selection = async () => {
    throw new NotFoundError('Not Found', 404);
  };
  await open();
  await chooseMissing();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to…' }));
  await waitFor(() => expect(currentToast()?.title).toBe('Not on this server yet'));
  expect(screen.queryByRole('button', { name: /Choose cards to add/ })).toBeNull();
  expect(screen.queryByText('3 chosen')).toBeNull();
});
