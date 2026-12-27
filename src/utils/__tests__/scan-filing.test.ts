import {
  filingLine,
  filingOf,
  filingSummary,
  scanDestinations,
  type NotFiledReason,
} from '../scan-filing';

const TRADE = { id: 2, name: 'Trade binder', binder_type: 'collection' };

describe('scanDestinations', () => {
  it('offers collection binders and Real Decks, never a planned list', () => {
    const list = [
      TRADE,
      { id: 1, name: '151 master set', binder_type: 'wishlist' },
      { id: 3, name: 'Lost Box', binder_type: 'deck' },
      { id: 4, name: 'Battle Deck', binder_type: 'physical_deck' },
      { id: 5, name: 'From before types' },
    ];
    expect(scanDestinations(list).map((b) => b.id)).toEqual([2, 4, 5]);
  });
});

describe('filingOf', () => {
  it('is nothing for a batch with no destination', () => {
    expect(filingOf(null, null, 1)).toBeNull();
    expect(filingOf(null, undefined, 1)).toBeNull();
  });

  it('says a card is filed only when every copy was', () => {
    const allocation = { binder_id: 2, binder_name: 'Trade binder', requested: 2, reason: null };
    expect(filingOf(TRADE, { ...allocation, allocated: 2 }, 2)?.reason).toBeNull();
    expect(filingOf(TRADE, { ...allocation, allocated: 1, reason: 'partial' }, 2)).toMatchObject({
      filed: 1,
      requested: 2,
      reason: 'partial',
    });
    expect(
      filingOf(TRADE, { ...allocation, allocated: 0, reason: 'no_unallocated_copies' }, 2)?.reason,
    ).toBe('no_unallocated_copies');
    expect(
      filingOf(TRADE, { ...allocation, allocated: 0, reason: 'list_unavailable' }, 2)?.reason,
    ).toBe('list_unavailable');
    // The count decides, not the words: a new reason, or none, claims nothing.
    expect(filingOf(TRADE, { ...allocation, allocated: 0 }, 2)?.reason).not.toBeNull();
    expect(filingOf(TRADE, {}, 1)?.reason).not.toBeNull();
  });

  it('takes no answer, for a batch that had a destination, as not filed', () => {
    // Upstream forgets a deleted binder, and answers as if there never was one.
    expect(filingOf(TRADE, null, 1)).toEqual({
      name: 'Trade binder',
      requested: 1,
      filed: 0,
      reason: 'list_unavailable',
    });
  });
});

describe('what is said', () => {
  const filing = (reason: NotFiledReason | null, filed = 0) => ({
    name: 'Trade binder',
    requested: 2,
    filed,
    reason,
  });

  it('is plain about each card', () => {
    expect(filingLine(filing(null, 2))).toBe('filed in Trade binder');
    expect(filingLine(filing('partial', 1))).toBe('1 of 2 filed in Trade binder');
    expect(filingLine(filing('no_unallocated_copies'))).toMatch(/^not filed/);
    expect(filingLine(filing('list_unavailable'))).toMatch(/^not filed/);
    expect(filingLine(filing('search_pick'))).toMatch(/not filed/);
    expect(filingLine(filing('unknown'))).toMatch(/^check Trade binder/);
  });

  it('is one message for the run, and none when all were filed', () => {
    expect(filingSummary([null, undefined, filing(null, 2)])).toBeNull();
    expect(filingSummary([filing(null, 2), filing('partial', 1)])).toEqual({
      title: 'Not everything was filed in Trade binder',
      message: '1 card was added to the collection but not fully filed. The list says which.',
    });
    expect(filingSummary([filing('partial', 1), filing('unknown')])).toEqual({
      title: 'Check Trade binder',
      message: '2 cards were added to the collection but may not be filed. The list says which.',
    });
  });
});
