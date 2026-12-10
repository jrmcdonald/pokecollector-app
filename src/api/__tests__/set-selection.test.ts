import { describeBlockers, selectionBlockers, selectionBody } from '../set-selection';

describe('set selection', () => {
  it('sends each card once, to the wishlist or a planned binder', () => {
    expect(selectionBody({ kind: 'wishlist' }, ['a_en', 'b_en', 'a_en'])).toEqual({
      target: 'wishlist',
      items: [{ card_id: 'a_en' }, { card_id: 'b_en' }],
    });
    expect(selectionBody({ kind: 'binder', binderId: 9 }, ['a_en'])).toEqual({
      target: 'binder',
      items: [{ card_id: 'a_en' }],
      binder_id: 9,
    });
    expect(selectionBody({ kind: 'new-binder', name: 'To get' }, ['a_en'])).toEqual({
      target: 'binder',
      items: [{ card_id: 'a_en' }],
      new_binder: { name: 'To get', binder_type: 'wishlist' },
    });
  });

  it('reads upstream’s blockers only from its own 409', () => {
    const blockers = [{ card_id: 'a_en', reason: 'not_found_or_not_accessible' }];
    expect(selectionBlockers({ code: 'set_selection_blocked', blockers })).toEqual(blockers);
    expect(selectionBlockers({ code: 'collection_assignment_conflict', blockers })).toBeNull();
    expect(selectionBlockers(undefined)).toBeNull();
  });

  it('names the blocked cards, a few at most', () => {
    const names = new Map([
      ['a_en', 'Pikachu'],
      ['b_en', 'Raichu'],
    ]);
    const card = (card_id: string) => ({ card_id, reason: 'not_found_or_not_accessible' });
    expect(describeBlockers([card('a_en'), card('b_en')], names)).toBe(
      'Nothing was added: Pikachu and Raichu could not be added from this set.',
    );
    expect(describeBlockers(['a_en', 'b_en', 'c_en', 'd_en', 'e_en'].map(card), names)).toBe(
      'Nothing was added: Pikachu, Raichu, c_en and 2 more could not be added from this set.',
    );
    expect(describeBlockers([{ binder_id: 9, reason: 'unsupported_binder_type' }], names)).toMatch(
      /binder/,
    );
  });
});
