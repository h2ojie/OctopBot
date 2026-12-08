import { scaleType, typeScale } from '../tokens';

describe('scaleType', () => {
  it('returns the style itself at factor 1', () => {
    expect(scaleType(typeScale.reading, 1)).toBe(typeScale.reading);
  });

  it('grows size and leading together, in whole points', () => {
    expect(scaleType(typeScale.reading, 1.12)).toEqual({
      ...typeScale.reading,
      fontSize: 19,
      lineHeight: 28,
    });
    expect(scaleType(typeScale.reading, 1.24)).toEqual({
      ...typeScale.reading,
      fontSize: 21,
      lineHeight: 31,
    });
  });

  it('leaves unset metrics unset', () => {
    expect(scaleType({ fontWeight: '600' }, 1.12)).toEqual({ fontWeight: '600' });
  });
});
