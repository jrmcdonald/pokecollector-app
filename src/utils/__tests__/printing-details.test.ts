import {
  cardLang,
  detailLabel,
  detailLabels,
  detailValue,
  mayHaveEffects,
  newDetailName,
  toggleDetail,
  withoutEffects,
} from '../printing-details';

const COSMOS = { name: 'Holo · Cosmos', value: '@holo/cosmos' };

describe('printing details', () => {
  it('sends an effect’s id and a custom detail’s name', () => {
    expect(detailValue(COSMOS)).toBe('@holo/cosmos');
    expect(detailValue({ name: 'Stamped', value: 'Stamped' })).toBe('Stamped');
    // A server before 1.66.0 sends no value: the name is the id.
    expect(detailValue({ name: 'Stamped' })).toBe('Stamped');
  });

  it('shows the label of an id, and a custom name as itself', () => {
    const labels = detailLabels([COSMOS]);
    expect(detailLabel('@holo/cosmos', labels)).toBe('Holo · Cosmos');
    expect(detailLabel('Stamped', labels)).toBe('Stamped');
  });

  it('keeps one effect at most', () => {
    const one = toggleDetail(['Stamped'], '@holo/striped');
    expect(toggleDetail(one, '@holo/cosmos')).toEqual(['Stamped', '@holo/cosmos']);
    expect(toggleDetail(['@holo/cosmos'], '@holo/cosmos')).toEqual([]);
  });

  it('compares custom names without case, effects exactly', () => {
    expect(toggleDetail(['Stamped'], 'stamped')).toEqual([]);
    // Upstream's prefix is case-sensitive: this is a custom name, not an effect.
    expect(toggleDetail(['@holo/cosmos'], '@HOLO/COSMOS')).toEqual([
      '@holo/cosmos',
      '@HOLO/COSMOS',
    ]);
  });

  it('drops effects and keeps custom details', () => {
    expect(withoutEffects(['@holo/cosmos', 'Stamped'])).toEqual(['Stamped']);
  });

  it('asks for effects only for English and German foils', () => {
    expect(mayHaveEffects({ cardId: 'a_en', lang: 'en', variant: 'Holo' })).toBe(true);
    expect(mayHaveEffects({ cardId: 'a_de', lang: 'de', variant: 'Reverse Holo' })).toBe(true);
    expect(mayHaveEffects({ cardId: 'a_en', lang: 'en', variant: 'Normal' })).toBe(false);
    expect(mayHaveEffects({ cardId: 'a_fr', lang: 'fr', variant: 'Holo' })).toBe(false);
  });

  it('reads a card’s language from its id when it has no lang', () => {
    expect(cardLang({ id: 'sv1-025_de' })).toBe('de');
    expect(cardLang({ id: 'sv1-025_en', lang: 'en' })).toBe('en');
    expect(cardLang({ id: 'custom-1' })).toBe('en');
  });

  it('refuses a typed name in upstream’s reserved namespace', () => {
    expect(newDetailName('  Staff  ')).toBe('Staff');
    expect(newDetailName('@holo/cosmos')).toBeNull();
    expect(newDetailName('  ')).toBeNull();
  });
});
