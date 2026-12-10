/**
 * The holo effects upstream has published for one card, language and finish
 * (`GET /api/collection/printing-detail-options`, upstream 1.66.0).
 *
 * Asked only while a copy's printing details are open, and only for an
 * English or German Holo or Reverse Holo card: upstream has none for any
 * other, so asking would be a request for an empty list. Kept for an hour,
 * so opening the same card's editor again costs nothing.
 *
 * A 503 means the server could not reach upstream's effect catalogue: the
 * effects are unknown, not absent, so nothing is offered and the picker
 * says so. A 404 means a server before 1.66.0, remembered for a day as the
 * artist pages are. Neither is retried.
 */
import { useQuery } from '@tanstack/react-query';

import { getPrintingEffectOptions } from '@/api/endpoints';
import { mayHaveEffects, type EffectIdentity } from '@/utils/printing-details';

import { useKeys } from './queries';
import { useMarkMissingOn, useServerFeature } from './use-server-feature';

export function usePrintingEffects(identity: EffectIdentity | null, open: boolean) {
  const { enabled, getClient, keys } = useKeys();
  const available = useServerFeature('printing-effects');
  const asks = identity !== null && mayHaveEffects(identity);
  const query = useQuery({
    queryKey: keys.printingEffects(
      identity?.cardId ?? '',
      identity?.lang ?? '',
      identity?.variant ?? '',
    ),
    queryFn: () => getPrintingEffectOptions(getClient(), identity!),
    enabled: enabled && open && asks && available,
    staleTime: 60 * 60 * 1000,
    // Never again at once: a 404 is an older server, and after a 503 upstream
    // briefly keeps its failure, so a retry would be a request for the same.
    retry: false,
  });
  useMarkMissingOn('printing-effects', query.error);
  return {
    /** Whether effects could be offered at all for this card and finish. */
    applies: asks && available,
    options: query.data ?? [],
    loading: query.isFetching && query.data === undefined,
    /** Not a 404: the catalogue could not be read, so availability is unknown. */
    failed: query.isError && query.error !== null && available,
  };
}
