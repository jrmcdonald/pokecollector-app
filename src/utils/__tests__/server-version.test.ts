import { isAtLeast } from '../server-version';

describe('isAtLeast', () => {
  it.each([
    ['1.66.17', '1.66.17', true],
    ['1.67.0', '1.66.17', true],
    ['2.0.0', '1.66.17', true],
    ['v1.67.1', '1.67.1', true],
    ['1.67.1-rc.1', '1.67.1', true],
    // Numbers, not text: "9" is not after "17".
    ['1.66.9', '1.66.17', false],
    ['1.65.99', '1.66.17', false],
    ['0.0.0', '1.66.17', false],
    ['dev', '1.66.17', false],
    ['', '1.66.17', false],
    [null, '1.66.17', false],
    [undefined, '1.66.17', false],
  ])('%s against %s is %s', (version, wanted, expected) => {
    expect(isAtLeast(version, wanted)).toBe(expected);
  });
});
