import { TIMES_ROMAN_GLYPH_COUNT, textWidth, wrapByWidth } from './pdf-text.util';

describe('PDF text measuring (Times-Roman)', () => {
  it('has a width for every printable ASCII character', () => {
    expect(TIMES_ROMAN_GLYPH_COUNT).toBe(95);
    expect(textWidth('0', 12)).toBe(6); // digits are 500/1000 em
  });

  it('keeps every wrapped line inside the given width', () => {
    for (const text of [
      'PH11-QA-CUST',
      'WHOLESALE',
      '1,714.29',
      'Issued invoice totals excluding sales tax',
    ]) {
      for (const width of [40, 55, 70]) {
        for (const line of wrapByWidth(text, width, 12))
          expect(textWidth(line, 12)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('does not break a word that fits', () => {
    expect(wrapByWidth('Invoices', textWidth('Invoices', 12), 12)).toEqual(['Invoices']);
  });
});
