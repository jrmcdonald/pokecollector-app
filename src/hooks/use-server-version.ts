/**
 * Features an older server would silently ignore, offered only once
 * `GET /api/health` has given a version that has them (`FEATURE_VERSIONS`).
 *
 * Asked at most once a day per account, when a screen first needs to know,
 * and kept in the persisted cache. No answer means not offered.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getServerVersion } from '@/api/endpoints';
import { FEATURE_VERSIONS, isAtLeast, type VersionedFeature } from '@/utils/server-version';

import { useKeys } from './queries';

const ONE_DAY = 24 * 60 * 60 * 1000;

function useVersionQuery() {
  const { cacheId, getClient } = useKeys();
  return {
    queryKey: [cacheId, 'server-version'] as const,
    queryFn: () => getServerVersion(getClient()),
    staleTime: ONE_DAY,
  };
}

/** Whether the server has the feature; false until it has said so. */
export function useServerHas(
  feature: VersionedFeature,
  { enabled = true }: { enabled?: boolean } = {},
): boolean {
  const { enabled: signedIn } = useKeys();
  const version = useQuery({ ...useVersionQuery(), enabled: signedIn && enabled });
  return isAtLeast(version.data, FEATURE_VERSIONS[feature]);
}

/** The same, for a tap that has to know before it goes on. */
export function useCheckServerHas() {
  const queryClient = useQueryClient();
  const query = useVersionQuery();
  return async (feature: VersionedFeature): Promise<boolean> => {
    try {
      const version = await queryClient.fetchQuery({ ...query, retry: false });
      return isAtLeast(version, FEATURE_VERSIONS[feature]);
    } catch {
      // Yesterday's answer is better than none: servers rarely go back.
      return isAtLeast(
        queryClient.getQueryData<string | null>(query.queryKey),
        FEATURE_VERSIONS[feature],
      );
    }
  };
}
