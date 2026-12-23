import {
  avatarImageSource,
  cardImageSource,
  collectionPhotoSource,
  hasCatalogueImage,
  scanPhotoSource,
} from '../images';

const proxy = { baseUrl: 'https://pc.example.com', headers: { 'CF-Access-Client-Id': 'id' } };

describe('cardImageSource', () => {
  it('uses the TCGdex URL directly, with no credentials', () => {
    const card = {
      id: 'sv1-001_en',
      images_small: 'https://assets.tcgdex.net/en/sv/sv01/001/low.webp',
      images_large: 'https://assets.tcgdex.net/en/sv/sv01/001/high.webp',
    };
    expect(cardImageSource(card, 'small', proxy)).toEqual({
      uri: card.images_small,
      cacheKey: card.images_small,
    });
    expect(cardImageSource(card, 'large', proxy)?.uri).toBe(card.images_large);
  });

  it('falls back to the other size before the proxy', () => {
    const card = {
      id: 'x',
      images_small: null,
      images_large: 'https://assets.tcgdex.net/x/high.webp',
    };
    expect(cardImageSource(card, 'small', proxy)?.uri).toBe(card.images_large);
  });

  it('sends custom cards through the proxy with the Access headers', () => {
    const card = { id: 'custom/1', custom_image_url: 'https://example.com/a.png' };
    expect(cardImageSource(card, 'large', proxy)).toEqual({
      uri: 'https://pc.example.com/api/images/card/custom%2F1/large',
      headers: proxy.headers,
      cacheKey: 'https://pc.example.com/api/images/card/custom%2F1/large',
    });
  });

  it('sends the login for a card made by hand, which only some accounts may see', () => {
    const card = { id: 'custom-1', is_custom: true, custom_image_url: 'https://example.com/a.png' };
    expect(cardImageSource(card, 'small', { ...proxy, token: 'jwt', scope: 'acct' })).toEqual({
      uri: 'https://pc.example.com/api/images/card/custom-1/small',
      headers: { ...proxy.headers, Authorization: 'Bearer jwt' },
      cacheKey: 'custom-card-acct-https://pc.example.com/api/images/card/custom-1/small',
    });
    // A catalogue card's needs no login, so none is sent.
    const catalogue = { ...card, is_custom: false };
    expect(
      cardImageSource(catalogue, 'small', { ...proxy, token: 'jwt', scope: 'acct' })?.headers,
    ).toEqual(proxy.headers);
  });

  describe('personal artwork', () => {
    const path = '/api/images/card-override/4f1c-ab?v=0123abcd';
    const card = {
      id: 'mcd21-25_en',
      custom_image_proxy_url: path,
      custom_image_url: 'https://example.com/shared.png',
    };
    const signedIn = { ...proxy, token: 'jwt', scope: 'acct' };

    it('comes from the server with the login, ahead of the shared custom image', () => {
      expect(cardImageSource(card, 'small', signedIn)).toEqual({
        uri: `https://pc.example.com${path}`,
        headers: { ...proxy.headers, Authorization: 'Bearer jwt' },
        cacheKey: `card-artwork-acct-${path}`,
      });
    });

    it('comes after the catalogue picture', () => {
      const official = 'https://assets.tcgdex.net/en/sv/sv01/001/low.webp';
      expect(cardImageSource({ ...card, images_small: official }, 'large', signedIn)).toEqual({
        uri: official,
        cacheKey: official,
      });
    });

    it('is kept apart per account, but not per address', () => {
      const key = (p: object) => cardImageSource(card, 'small', { ...signedIn, ...p })?.cacheKey;
      expect(key({ scope: 'other' })).not.toBe(key({}));
      expect(key({ baseUrl: 'http://pc.example.com:3000' })).toBe(key({}));
    });

    it('is not asked for without a login', () => {
      expect(cardImageSource(card, 'small', proxy)?.uri).toBe(
        'https://pc.example.com/api/images/card/mcd21-25_en/small',
      );
    });

    it.each([
      'https://elsewhere.example.com/api/images/card-override/1',
      '//elsewhere.example.com/api/images/card-override/1',
      '@elsewhere.example.com/api/images/card-override/1',
      '/api/images/card-override/../../auth/me',
      '/api/auth/me',
      '',
    ])('never sends the login to %p', (url) => {
      const odd = { id: 'x', custom_image_proxy_url: url };
      expect(cardImageSource(odd, 'small', signedIn)).toBeNull();
      expect(hasCatalogueImage(odd)).toBe(false);
    });
  });

  it('returns null when there is no image at all', () => {
    expect(cardImageSource({ id: 'x' }, 'small', proxy)).toBeNull();
  });
});

describe('avatarImageSource', () => {
  it("uses the server's cached artwork with the Access headers and an address-free cache key", () => {
    expect(avatarImageSource(25, proxy)).toEqual({
      uri: 'https://pc.example.com/api/pokedex/images/artwork/25.png',
      headers: proxy.headers,
      cacheKey: 'pokedex-artwork-25',
    });
  });

  it('has nothing for no avatar or one out of range', () => {
    expect(avatarImageSource(null, proxy)).toBeNull();
    expect(avatarImageSource(0, proxy)).toBeNull();
    expect(avatarImageSource(152, proxy)).toBeNull();
    expect(avatarImageSource(25, { baseUrl: '', headers: {} })).toBeNull();
  });
});

describe('collectionPhotoSource', () => {
  const withLogin = { ...proxy, token: 'jwt', scope: 'acct1' };

  it('sends the login as well as the Access headers, keyed per account and entry', () => {
    expect(collectionPhotoSource(42, withLogin)).toEqual({
      uri: 'https://pc.example.com/api/collection/42/photo',
      headers: { ...proxy.headers, Authorization: 'Bearer jwt' },
      cacheKey: 'collection-photo-acct1-42',
    });
  });

  it('takes a new cache key once the photo has been changed', () => {
    expect(collectionPhotoSource(42, withLogin, 1790000000000)?.cacheKey).toBe(
      'collection-photo-acct1-42-v1790000000000',
    );
  });

  it('has nothing without an entry or a login', () => {
    expect(collectionPhotoSource(null, withLogin)).toBeNull();
    expect(collectionPhotoSource(42, { ...withLogin, token: null })).toBeNull();
  });
});

describe('scanPhotoSource', () => {
  it('asks upstream for the photo with the login, cached per account, job and item', () => {
    expect(scanPhotoSource(4, 9, { ...proxy, token: 't', scope: 'acct' })).toEqual({
      uri: 'https://pc.example.com/api/cards/recognize/jobs/4/items/9/image',
      headers: { ...proxy.headers, Authorization: 'Bearer t' },
      cacheKey: 'scan-photo-acct-4-9',
    });
  });

  it('needs a login', () => {
    expect(scanPhotoSource(4, 9, { ...proxy, token: null, scope: 'acct' })).toBeNull();
  });
});

describe('hasCatalogueImage', () => {
  it('counts the TCGdex pictures and a custom one, not the owner’s photo', () => {
    expect(hasCatalogueImage({ id: 'a', images_small: 'https://x/low.webp' })).toBe(true);
    expect(hasCatalogueImage({ id: 'a', images_large: 'https://x/high.webp' })).toBe(true);
    expect(hasCatalogueImage({ id: 'a', custom_image_url: 'https://x/c.png' })).toBe(true);
    expect(hasCatalogueImage({ id: 'a', images_small: null, images_large: null })).toBe(false);
  });
});
