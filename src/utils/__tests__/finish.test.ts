import { finishNamer } from '../finish';

describe('finishNamer', () => {
  const entry = (id: string, variant?: string | null) => ({ id, variant });

  it('names a finish asked for, and says nothing of any finish', () => {
    const list = [entry('a', 'Holo'), entry('b'), entry('c', null)];
    expect(list.map(finishNamer(list, (e) => e.id))).toEqual(['Holo', null, null]);
  });

  it('says "Any finish" where the same card is listed more than once', () => {
    const list = [entry('a', 'Holo'), entry('a', null), entry('b', null)];
    expect(list.map(finishNamer(list, (e) => e.id))).toEqual(['Holo', 'Any finish', null]);
  });
});
