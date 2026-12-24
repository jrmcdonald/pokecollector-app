/**
 * Comparing the version `GET /api/health` reports ("1.67.1").
 *
 * Most features a server may lack are found out from a 404. These are not: an
 * older server ignores a field it does not know and answers as if all were
 * well, so the app asks for the version before offering them.
 */

/** The upstream release each silently ignored field arrived in. */
export const FEATURE_VERSIONS = {
  /** `binder_id` on a scan job. */
  'scan-filing': '1.66.17',
  /** `variant` on a planned binder's or deck's cards. */
  'planned-finish': '1.67.1',
} as const;
export type VersionedFeature = keyof typeof FEATURE_VERSIONS;

function parse(version: string | null | undefined): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version?.trim() ?? '');
  return match ? match.slice(1).map(Number) : null;
}

/** Whether `version` is `wanted` or later. A version that cannot be read is not. */
export function isAtLeast(version: string | null | undefined, wanted: string): boolean {
  const have = parse(version);
  const want = parse(wanted);
  if (!have || !want) return false;
  for (const [i, part] of want.entries()) {
    const difference = (have[i] ?? 0) - part;
    if (difference !== 0) return difference > 0;
  }
  return true;
}
