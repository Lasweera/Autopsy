import { latin, markdownToPdf } from './pdf.js';

describe('latin', () => {
  it('keeps Western text and replaces what the fonts lack', () => {
    expect(latin('Zürich \u2192 Paris \u2013 ok')).toBe('Zürich -> Paris - ok');
    expect(latin('\u4f60\u597d')).toBe('??');
  });
});

describe('markdownToPdf', () => {
  it('makes a PDF from headings, lists, tables and code', async () => {
    const pdf = await markdownToPdf(
      '# Title\n\nText with **bold** and `code`.\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```\nx = 1\n```\n',
      'Title',
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(800);
  });

  it('spreads a long report over several pages', async () => {
    const long = Array.from({ length: 300 }, (_, i) => `- line ${i}`).join(
      '\n',
    );
    const pdf = await markdownToPdf(long, 'Long');
    expect(
      pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length,
    ).toBeGreaterThan(2);
  });
});

describe('latin marks', () => {
  it('drops a mark rather than the whole letter', () => {
    expect(latin('Dvořák, Łódź, č')).toBe('Dvorák, ?ódz, c');
  });
});
