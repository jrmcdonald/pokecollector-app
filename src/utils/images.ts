/**
 * Where a card's image comes from.
 *
 * The API already returns full TCGdex CDN URLs (`.../low.webp`, `.../high.webp`)
 * for every catalogue card. Those need no credentials and cost the backend no
 * request. Only cards without a TCGdex image go through PokeCollector's image
 * proxy, which is behind Access and so needs the service token headers.
 */
import type { ImageSource } from 'expo-image';

export interface CardImageFields {
  id: string;
  images_small?: string | null;
  images_large?: string | null;
  /** This account's own picture for a catalogue card (upstream 1.66.16). */
  custom_image_proxy_url?: string | null;
  custom_image_url?: string | null;
  /** A card made by hand in PokeCollector, not one from the catalogue. */
  is_custom?: boolean | null;
  /** For the placeholder of a card with no picture: Energy gets its own. */
  supertype?: string | null;
}

export type ImageSize = 'small' | 'large';

/**
 * The path of the account's personal artwork, if it is one. Only that route
 * is ever sent the login: anything else, a full URL above all, is ignored.
 */
function artworkPath(card: CardImageFields): string | null {
  const path = card.custom_image_proxy_url;
  return path && /^\/api\/images\/card-override\/[\w-]+(\?[\w=&.-]*)?$/.test(path) ? path : null;
}

/**
 * Whether the card has a picture whoever owns it: the catalogue's, this
 * account's personal artwork, or a custom one. Without any, the owner's photo
 * of their copy is what is left.
 */
export function hasCatalogueImage(card: CardImageFields): boolean {
  return !!(card.images_small || card.images_large || artworkPath(card) || card.custom_image_url);
}

/** The server an image comes from, and the account asking, when signed in. */
export interface ImageProxy {
  baseUrl: string;
  headers: Record<string, string>;
  token?: string | null;
  /** The account's cache id, for pictures only that account may see. */
  scope?: string;
}

/**
 * The card's picture, in upstream's order: the catalogue's, this account's
 * personal artwork, then the custom one everyone sees. The artwork needs the
 * login and belongs to one account, so its copy on disk is kept per account;
 * the path's `v` changes when the artwork does.
 */
export function cardImageSource(
  card: CardImageFields,
  size: ImageSize,
  proxy: ImageProxy,
): ImageSource | null {
  const direct = size === 'small' ? card.images_small : card.images_large;
  const other = size === 'small' ? card.images_large : card.images_small;
  const cdn = direct ?? other;
  if (cdn) return { uri: cdn, cacheKey: cdn };

  const artwork = artworkPath(card);
  if (artwork && proxy.baseUrl && proxy.token) {
    return {
      uri: `${proxy.baseUrl}${artwork}`,
      headers: { ...proxy.headers, Authorization: `Bearer ${proxy.token}` },
      cacheKey: `card-artwork-${proxy.scope}-${artwork}`,
    };
  }

  if (card.custom_image_url) {
    const uri = `${proxy.baseUrl}/api/images/card/${encodeURIComponent(card.id)}/${size}`;
    // Since 1.66.4 a card made by hand shows only to those who may see it, so
    // it wants the login, and its copy on disk belongs to this account.
    if (card.is_custom && proxy.token) {
      return {
        uri,
        headers: { ...proxy.headers, Authorization: `Bearer ${proxy.token}` },
        cacheKey: `custom-card-${proxy.scope}-${uri}`,
      };
    }
    return { uri, headers: proxy.headers, cacheKey: uri };
  }
  return null;
}

/**
 * A PokeCollector account's avatar: the Pokémon (1–151) chosen in the web UI,
 * as the official artwork the server keeps in its own cache. That route needs
 * no PokeCollector login, only Access. The cache key leaves out the address,
 * so the primary and fallback share one copy on disk, and it is fetched once
 * per Pokémon, not once per screen.
 *
 * The artwork is not bundled with the app: it is not ours to redistribute.
 */
export function avatarImageSource(
  avatarId: number | null | undefined,
  proxy: { baseUrl: string; headers: Record<string, string> },
): ImageSource | null {
  if (!avatarId || !Number.isInteger(avatarId) || avatarId < 1 || avatarId > 151) return null;
  if (!proxy.baseUrl) return null;
  return {
    uri: `${proxy.baseUrl}/api/pokedex/images/artwork/${avatarId}.png`,
    headers: proxy.headers,
    cacheKey: `pokedex-artwork-${avatarId}`,
  };
}

/**
 * The owner's own photo of a collection entry, for a card with no catalogue
 * or custom image: the same fallback PokeCollector's web UI uses. It needs
 * the PokeCollector login as well as Access, and costs a request, so it is
 * only ever the last resort, cached on disk per entry and `version`.
 */
export function collectionPhotoSource(
  itemId: number | null | undefined,
  proxy: { baseUrl: string; headers: Record<string, string>; token: string | null; scope: string },
  version = 0,
): ImageSource | null {
  if (!itemId || !proxy.baseUrl || !proxy.token) return null;
  return {
    uri: `${proxy.baseUrl}/api/collection/${itemId}/photo`,
    headers: { ...proxy.headers, Authorization: `Bearer ${proxy.token}` },
    // The photo can be replaced from the card screen; a new version is a new
    // key, so the old copy on disk is never shown for the new one.
    cacheKey: `collection-photo-${proxy.scope}-${itemId}${version ? `-v${version}` : ''}`,
  };
}

/**
 * Upstream's copy of a scanned photo, for a batch photo the phone no longer
 * has (taken in the web UI, or the cache was cleared). It needs the login
 * and costs a request, so only a photo opened for review asks for it.
 */
export function scanPhotoSource(
  jobId: number,
  itemId: number,
  proxy: { baseUrl: string; headers: Record<string, string>; token: string | null; scope: string },
): ImageSource | null {
  if (!proxy.baseUrl || !proxy.token) return null;
  return {
    uri: `${proxy.baseUrl}/api/cards/recognize/jobs/${jobId}/items/${itemId}/image`,
    headers: { ...proxy.headers, Authorization: `Bearer ${proxy.token}` },
    cacheKey: `scan-photo-${proxy.scope}-${jobId}-${itemId}`,
  };
}
