import {
  DRAWER_WIDTH_COMPACT,
  DRAWER_WIDTH_REGULAR,
  FORM_MAX_WIDTH,
  READABLE_MAX_WIDTH,
  SHEET_MAX_WIDTH,
  drawerWidth,
  readableGutters,
  sheetWidth,
  widthClass,
} from '../adaptive-layout';

describe('widthClass', () => {
  it('treats phones as compact and tablets as regular', () => {
    expect(widthClass(320)).toBe('compact');
    expect(widthClass(430)).toBe('compact');
    expect(widthClass(599)).toBe('compact');
    expect(widthClass(600)).toBe('regular');
    expect(widthClass(820)).toBe('regular');
    expect(widthClass(1366)).toBe('regular');
  });
});

describe('readableGutters', () => {
  it('keeps the plain screen margin on a phone', () => {
    expect(readableGutters(393, { margin: 16 })).toEqual({ paddingLeft: 16, paddingRight: 16 });
  });

  it('centres a 720pt column on a wide window', () => {
    const gutters = readableGutters(1180, { margin: 16 });
    expect(gutters.paddingLeft).toBe(gutters.paddingRight);
    expect(1180 - gutters.paddingLeft - gutters.paddingRight).toBe(READABLE_MAX_WIDTH);
  });

  it('does not add extra padding until the column is full', () => {
    // 16 + 720 + 16 = 752: anything up to that only gets the margin.
    expect(readableGutters(752, { margin: 16 })).toEqual({ paddingLeft: 16, paddingRight: 16 });
    expect(readableGutters(760, { margin: 16 })).toEqual({ paddingLeft: 20, paddingRight: 20 });
  });

  it('honours a narrower cap for forms', () => {
    const gutters = readableGutters(1024, { margin: 24, maxWidth: FORM_MAX_WIDTH });
    expect(1024 - gutters.paddingLeft - gutters.paddingRight).toBe(FORM_MAX_WIDTH);
  });

  it('clears a side inset without stacking the margin on top of it', () => {
    expect(readableGutters(430, { margin: 16, insets: { left: 48, right: 0 } })).toEqual({
      paddingLeft: 48,
      paddingRight: 16,
    });
    // A small inset is already covered by the margin.
    expect(readableGutters(430, { margin: 16, insets: { left: 8, right: 8 } })).toEqual({
      paddingLeft: 16,
      paddingRight: 16,
    });
  });

  it('centres within the safe area when the insets are uneven', () => {
    const gutters = readableGutters(1000, { margin: 16, insets: { left: 60, right: 0 } });
    expect(gutters.paddingLeft - gutters.paddingRight).toBe(60 - 16);
    expect(1000 - gutters.paddingLeft - gutters.paddingRight).toBe(READABLE_MAX_WIDTH);
  });

  it('never returns fractional padding', () => {
    const gutters = readableGutters(1001, { margin: 16 });
    expect(Number.isInteger(gutters.paddingLeft)).toBe(true);
    expect(Number.isInteger(gutters.paddingRight)).toBe(true);
  });
});

describe('drawerWidth', () => {
  it('keeps the designed width on phones', () => {
    expect(drawerWidth(393)).toBe(DRAWER_WIDTH_COMPACT);
    expect(drawerWidth(375)).toBe(DRAWER_WIDTH_COMPACT);
  });

  it('leaves part of a very narrow window to the scrim', () => {
    expect(drawerWidth(320)).toBeLessThan(320);
    expect(drawerWidth(320)).toBe(Math.round(320 * 0.86));
  });

  it('grows a little on wide windows but never fills them', () => {
    expect(drawerWidth(820)).toBe(DRAWER_WIDTH_REGULAR);
    expect(drawerWidth(1366)).toBe(DRAWER_WIDTH_REGULAR);
  });

  it('adds the leading inset the panel pads by', () => {
    expect(drawerWidth(820, 24)).toBe(DRAWER_WIDTH_REGULAR + 24);
    expect(drawerWidth(820, -4)).toBe(DRAWER_WIDTH_REGULAR);
  });
});

describe('sheetWidth', () => {
  it('spans the window on phones', () => {
    expect(sheetWidth(393)).toBeNull();
  });

  it('caps the sheet on wide windows', () => {
    expect(sheetWidth(820)).toBe(SHEET_MAX_WIDTH);
    expect(sheetWidth(1366)).toBe(SHEET_MAX_WIDTH);
  });
});
