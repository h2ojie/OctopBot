import { isSvgUrl } from '../avatar-url';

describe('isSvgUrl', () => {
  it('matches an .svg path in any case', () => {
    expect(isSvgUrl('/api/agents/a1/avatar.svg')).toBe(true);
    expect(isSvgUrl('https://example.com/icons/Expert.SVG')).toBe(true);
  });

  it('ignores the query and the fragment', () => {
    expect(isSvgUrl('/avatars/a1.svg?v=2')).toBe(true);
    expect(isSvgUrl('/avatars/a1.svg#icon')).toBe(true);
    expect(isSvgUrl('/avatars/a1.svg?v=2#icon')).toBe(true);
  });

  it('does not match raster images or an .svg outside the path', () => {
    expect(isSvgUrl('/avatars/a1.png')).toBe(false);
    expect(isSvgUrl('/avatars/a1.png?format=.svg')).toBe(false);
    expect(isSvgUrl('/avatars/a1.png#.svg')).toBe(false);
    expect(isSvgUrl('')).toBe(false);
  });
});
