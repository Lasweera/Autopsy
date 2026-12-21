import PDFDocument from 'pdfkit';

/**
 * The built-in PDF fonts cover Western European text only, so anything else is
 * written as a plain stand-in rather than as garbage.
 */
export function latin(text: string): string {
  return text
    .replace(/[\u2192\u2794]/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25cf]/g, '*')
    .replace(/[^\t\x20-\x7e\xa0-\xff]/g, '?');
}

const plain = (line: string) =>
  latin(
    line
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)'),
  );

/** A readable PDF of a Markdown report: headings, lists, tables, code. */
export function markdownToPdf(
  markdown: string,
  title: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 54,
      info: { Title: latin(title), Producer: 'Architecture Autopsy' },
      compress: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let code = false;
    for (const raw of markdown.split(/\r?\n/)) {
      if (raw.trimStart().startsWith('```')) {
        code = !code;
        continue;
      }
      if (code) {
        doc
          .font('Courier')
          .fontSize(8.5)
          .text(latin(raw) || ' ');
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(raw);
      if (heading) {
        const size = [20, 16, 13.5, 12, 11, 10][heading[1]!.length - 1]!;
        doc.moveDown(0.6).font('Helvetica-Bold').fontSize(size);
        doc.text(plain(heading[2]!)).moveDown(0.2);
        continue;
      }
      if (!raw.trim()) {
        doc.moveDown(0.4);
        continue;
      }
      if (/^\|\s*:?-{2,}/.test(raw)) continue;
      doc.font('Helvetica').fontSize(10);
      if (raw.startsWith('|')) {
        const cells = raw
          .split('|')
          .slice(1, -1)
          .map((c) => plain(c.trim()));
        doc.text(cells.join('   |   '));
        continue;
      }
      const bullet = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(raw);
      if (bullet) {
        const indent = Math.min(4, Math.floor(bullet[1]!.length / 2)) * 14;
        const mark = /\d/.test(bullet[2]!) ? bullet[2]! : '*';
        doc.text(
          `${mark} ${plain(bullet[3]!)}`,
          doc.page.margins.left + indent,
          undefined,
          {
            indent: 0,
          },
        );
        doc.x = doc.page.margins.left;
        continue;
      }
      doc.text(plain(raw.replace(/^>\s?/, '')));
    }
    doc.end();
  });
}
