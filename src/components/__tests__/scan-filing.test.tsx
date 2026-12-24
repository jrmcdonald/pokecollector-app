/**
 * Filing a batch into a binder or Real Deck: choosing it before the batch is
 * sent, and what the review says and does as the cards are added.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { ConflictError, NetworkError, NotFoundError } from '@/api/errors';
import type { ScanJob } from '@/api/schemas';
import Scan from '@/app/(tabs)/scan';
import ScanReview from '@/app/scans/[id]';
import { currentToast, dismissToast } from '@/utils/toast';

import { FileInto } from '../scan/file-into';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    back: jest.fn(),
    setParams: jest.fn(),
  },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: '12' }),
  Stack: { Screen: () => null },
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 59, right: 0, bottom: 34, left: 0 }),
}));
let mockCamera = false;
jest.mock('react-native-vision-camera', () => ({
  Camera: () => null,
  // Without a camera: the screen that scans from the library.
  useCameraDevice: () => (mockCamera ? { id: 'back' } : undefined),
  useCameraPermission: () => ({ hasPermission: true, canRequestPermission: false }),
  usePhotoOutput: () => ({}),
}));
jest.mock('@/hooks/use-auto-capture', () => ({ useAutoCapture: () => ({ status: 'looking' }) }));

const mockPhotos = jest.fn();
jest.mock('@/utils/library', () => ({ photosFromLibrary: () => mockPhotos() }));
jest.mock('@/utils/batch-photos', () => ({
  batchPhotoUri: () => null,
  keepBatchPhotos: jest.fn(),
  forgetBatchPhotos: jest.fn(),
  pruneBatchPhotos: jest.fn(),
}));

const mockPick = jest.fn();
jest.mock('@/utils/pick', () => ({ pick: (...args: unknown[]) => mockPick(...args) }));

const mockRequest = jest.fn();
let mockVersion: string | null = '1.67.1';
jest.mock('@/session/session', () => ({
  useSession: () => ({
    session: {
      status: 'signedIn',
      cacheId: 'acct',
      accounts: [],
      credentials: { username: 'ash' },
      client: { activeBaseUrl: 'https://pc.example.com', proxyHeaders: {}, sessionToken: 't' },
    },
    getClient: () => ({
      request: mockRequest,
      requestAnonymous: async () => ({ version: mockVersion }),
    }),
  }),
}));

const LISTS = [
  { id: 1, name: '151 master set', binder_type: 'wishlist' },
  { id: 2, name: 'Trade binder', binder_type: 'collection' },
  { id: 3, name: 'Lost Box', binder_type: 'deck' },
  { id: 4, name: 'Battle Deck', binder_type: 'physical_deck' },
];

let queryClient: QueryClient;
beforeEach(() => {
  jest.clearAllMocks();
  mockVersion = '1.67.1';
  mockCamera = false;
  const shown = currentToast();
  if (shown) dismissToast(shown.id);
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
});
afterEach(() => queryClient.clear());

function withQueries(ui: ReactNode) {
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>;
}

const posts = () =>
  mockRequest.mock.calls.filter(([, options]) => options?.method === 'POST') as [
    string,
    { form?: FormData; body?: FormData; query?: object; json?: object },
  ][];

describe('FileInto', () => {
  it('is a button that says where the cards go', async () => {
    const onPress = jest.fn();
    await render(<FileInto destination={null} onPress={onPress} />);
    await userEvent.press(screen.getByRole('button', { name: 'File into: None' }));
    expect(onPress).toHaveBeenCalled();
    await render(<FileInto destination={LISTS[1]!} disabled onPress={onPress} />);
    expect(screen.getByRole('button', { name: 'File into: Trade binder' })).toBeDisabled();
  });
});

describe('sending a batch', () => {
  let answer: () => unknown;
  beforeEach(() => {
    answer = () => ({ id: 12, status: 'pending', binder: LISTS[1] });
    mockPhotos.mockResolvedValue({ files: [new Blob(['jpeg'])], failed: 0 });
    mockRequest.mockImplementation(async (path: string, options: { method?: string } = {}) => {
      if (path === '/api/binders/') return LISTS;
      if (path === '/api/cards/recognize/jobs')
        return options.method === 'POST' ? answer() : { jobs: [] };
      throw new Error(`Unexpected ${path}`);
    });
  });

  const send = () =>
    userEvent.press(screen.getByRole('button', { name: 'Scan photos from your library' }));
  const form = (n = 0) =>
    Object.values(posts()[n]?.[1] ?? {}).find((v) => v instanceof FormData) as FormData;

  it('files into the binder chosen, for that batch only', async () => {
    await render(withQueries(<Scan />));
    mockPick.mockResolvedValueOnce(1);
    await userEvent.press(await screen.findByRole('button', { name: 'File into: None' }));
    // Planned lists cannot hold a scan, so they are not offered.
    expect(mockPick).toHaveBeenCalledWith('File into', [
      'None',
      'Trade binder',
      'Battle Deck (Real Deck)',
    ]);
    expect(await screen.findByRole('button', { name: 'File into: Trade binder' })).toBeTruthy();

    await send();
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(form().get('binder_id')).toBe('2');
    expect(await screen.findByRole('button', { name: 'File into: None' })).toBeTruthy();
    expect(currentToast()).toBeNull();
  });

  it('sends no binder unless one was chosen', async () => {
    answer = () => ({ id: 12, status: 'pending', binder: null });
    await render(withQueries(<Scan />));
    await screen.findByRole('button', { name: 'File into: None' });
    await send();
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(form().has('binder_id')).toBe(false);
  });

  it('is on the camera in batch mode only', async () => {
    mockCamera = true;
    await render(withQueries(<Scan />));
    await screen.findByRole('button', { name: 'Take the photo' });
    expect(screen.queryByRole('button', { name: /^File into/ })).toBeNull();

    await userEvent.press(screen.getByRole('radio', { name: /^Batch/ }));
    expect(await screen.findByRole('button', { name: 'File into: None' })).toBeTruthy();

    await userEvent.press(screen.getByRole('radio', { name: /^One card/ }));
    expect(screen.queryByRole('button', { name: /^File into/ })).toBeNull();
  });

  it('offers nothing on a server that would ignore it', async () => {
    mockVersion = '1.66.16';
    await render(withQueries(<Scan />));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: /^File into/ })).toBeNull();
  });

  it('says when the server did not take the binder', async () => {
    answer = () => ({ id: 12, status: 'pending' });
    await render(withQueries(<Scan />));
    mockPick.mockResolvedValueOnce(1);
    await userEvent.press(await screen.findByRole('button', { name: 'File into: None' }));
    await send();
    await waitFor(() => expect(currentToast()?.title).toBe('Not filing into Trade binder'));
  });

  it('says when the binder has gone, and sends nothing on', async () => {
    answer = () => {
      throw new NotFoundError('Card list not found.', 404);
    };
    await render(withQueries(<Scan />));
    mockPick.mockResolvedValueOnce(1);
    await userEvent.press(await screen.findByRole('button', { name: 'File into: None' }));
    await send();
    await waitFor(() => expect(currentToast()?.title).toBe('Can’t file into Trade binder'));
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('the review', () => {
  const match = {
    id: 'sv1-025_en',
    tcg_card_id: 'sv1-025',
    name: 'Pikachu',
    number: '025',
    set_abbreviation: 'svi',
  };
  const item = (id: number, matches: object[] = [match]) => ({
    id,
    position: id - 1,
    status: 'done',
    resolved: false,
    matches,
  });
  const eevee = { id: 'mew-133_en', name: 'Eevee', number: '133', set_id: 'mew' };
  let job: ScanJob;
  let allocation: object | null;
  let file: () => unknown;

  beforeEach(() => {
    job = { id: 12, status: 'done', total: 1, binder: LISTS[1], items: [item(1)] };
    allocation = { binder_id: 2, binder_name: 'Trade binder', requested: 1, allocated: 1 };
    file = () => ({ message: 'Added' });
    mockRequest.mockImplementation(async (path: string) => {
      if (path === '/api/cards/recognize/jobs/12') return job;
      if (path.endsWith('/resolve-and-add'))
        return { item: { id: 1 }, collection_item: { id: 80 }, binder_allocation: allocation };
      if (path.startsWith('/api/cards/search'))
        return { data: [eevee], total_count: 1, page: 1, page_size: 30 };
      if (path === '/api/collection/') return { id: 81, card_id: eevee.id, quantity: 1 };
      if (path.endsWith('/collection-items')) return file();
      if (path.endsWith('/resolve')) return { id: 1, status: 'done', resolved: true };
      return [];
    });
  });

  const addAll = async () =>
    userEvent.press(await screen.findByRole('button', { name: /^Add \d+ to collection/ }));

  it('shows where the cards go, however the batch was started', async () => {
    await render(withQueries(<ScanReview />));
    expect(await screen.findByText('Filing into Trade binder')).toBeTruthy();
  });

  it('shows nothing for a batch with no destination, or an older server', async () => {
    delete job.binder;
    allocation = null;
    await render(withQueries(<ScanReview />));
    await addAll();
    expect(await screen.findByRole('button', { name: 'Photo 1, Pikachu, Added' })).toBeTruthy();
    expect(screen.queryByText(/Filing/)).toBeNull();
    expect(currentToast()).toBeNull();
  });

  it('says a card was filed when the server says so', async () => {
    await render(withQueries(<ScanReview />));
    await addAll();
    expect(
      await screen.findByRole('button', {
        name: 'Photo 1, Pikachu, Added · filed in Trade binder',
      }),
    ).toBeTruthy();
    expect(currentToast()).toBeNull();
  });

  it('says a card not filed is still in the collection, not that it failed', async () => {
    allocation = { ...allocation, allocated: 0, reason: 'no_unallocated_copies' };
    await render(withQueries(<ScanReview />));
    await addAll();
    expect(
      await screen.findByRole('button', { name: /Added · not filed: no free copies/ }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(currentToast()).toMatchObject({
        kind: 'info',
        title: 'Not everything was filed in Trade binder',
      }),
    );
    expect(screen.queryByText(/Not added/)).toBeNull();
  });

  it('does not claim a card was filed when the answer to adding it was lost', async () => {
    mockRequest.mockImplementation(async (path: string) => {
      if (path === '/api/cards/recognize/jobs/12') return job;
      if (path.endsWith('/resolve-and-add')) {
        throw new ConflictError('This scan has already been handled.', 409);
      }
      return [];
    });
    await render(withQueries(<ScanReview />));
    await addAll();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull());
    expect(screen.queryByText(/filed in/)).toBeNull();
  });

  it('reads the binders and decks again once, after the last card', async () => {
    job = { ...job, total: 2, items: [item(1), item(2)] };
    queryClient.setQueryData(['acct', 'binder-contents'], [{ id: 1 }, { id: 2 }]);
    queryClient.setQueryData(['acct', 'deck-contents'], [{ id: 2 }, { id: 4 }]);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    await render(withQueries(<ScanReview />));
    await addAll();
    await waitFor(
      () =>
        expect(screen.getAllByRole('button', { name: /filed in Trade binder/ })).toHaveLength(2),
      { timeout: 5000 },
    );
    const times = (key: string) =>
      invalidate.mock.calls.filter(([f]) => f?.queryKey?.[1] === key).length;
    await waitFor(() => expect(times('binders')).toBe(1));
    expect(times('binder')).toBe(1);
    expect(times('decks')).toBe(1);
    expect(times('deck-contents')).toBe(1);
    // The list filed into is read again; the rest are as they were.
    expect(queryClient.getQueryData(['acct', 'binder-contents'])).toEqual([{ id: 1 }]);
    expect(queryClient.getQueryData(['acct', 'deck-contents'])).toEqual([{ id: 4 }]);
  });

  describe('a card found by search', () => {
    beforeEach(() => {
      job = { ...job, items: [item(1, [])] };
    });

    async function searchAndAdd() {
      await render(withQueries(<ScanReview />));
      await userEvent.press(await screen.findByRole('button', { name: /^Photo 1/ }));
      await userEvent.type(await screen.findByLabelText('Search the catalogue'), 'eevee');
      await userEvent.press(await screen.findByRole('button', { name: /^Eevee/ }));
      await userEvent.press(screen.getByRole('button', { name: 'Done' }));
      await addAll();
    }

    const filed = () => posts().filter(([path]) => path.endsWith('/collection-items'));

    it('is filed by the copy just added', async () => {
      await searchAndAdd();
      expect(
        await screen.findByRole('button', { name: /Eevee, Added · filed in Trade binder/ }),
      ).toBeTruthy();
      expect(filed()).toEqual([
        [
          '/api/binders/2/collection-items',
          expect.objectContaining({ query: { collection_item_id: 81, quantity: 1 } }),
        ],
      ]);
    });

    it('is never filed twice when the answer is lost, and says so', async () => {
      file = () => {
        throw new NetworkError('No answer');
      };
      await searchAndAdd();
      expect(
        await screen.findByRole('button', { name: /Added · check Trade binder/ }),
      ).toBeTruthy();
      expect(filed()).toHaveLength(1);
      expect(currentToast()?.title).toBe('Check Trade binder');
    });

    it('is not filed into a Real Deck, and says so', async () => {
      job = { ...job, binder: LISTS[3] };
      await searchAndAdd();
      expect(
        await screen.findByRole('button', { name: /from search, so not filed in Battle Deck/ }),
      ).toBeTruthy();
      expect(filed()).toHaveLength(0);
      expect(posts().some(([path]) => path.includes('/decks/'))).toBe(false);
    });
  });
});
