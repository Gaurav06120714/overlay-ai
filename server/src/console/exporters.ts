// CSV / JSON / PDF output for the export centre. The PDF writer is deliberately tiny (text tables, Helvetica,
// A4 landscape, multiple pages) so exports need no extra dependency.
export type Row = Record<string, unknown>;

const cell = (v: unknown): string => v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);

export function toCsv(rows: Row[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no spreadsheet formula injection
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(cell(r[c]))).join(','))].join('\n') + '\n';
}

export function toJson(rows: Row[]): string {
  return JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? Number(v) : v), 2);
}

export function toPdf(title: string, rows: Row[]): Buffer {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 8);
  const W = 842, H = 595, M = 32, LINE = 13, FS = 8;
  const colW = (W - 2 * M) / Math.max(1, cols.length);
  const maxChars = Math.max(4, Math.floor(colW / (FS * 0.5)));
  const pdfText = (s: string) => s.replace(/[^\x20-\x7E]/g, '?').replace(/([\\()])/g, '\\$1');
  const fit = (s: string) => (s.length > maxChars ? s.slice(0, maxChars - 1) + '~' : s);
  const perPage = Math.floor((H - 2 * M - 40) / LINE);
  const pages: string[] = [];
  const total = Math.max(1, Math.ceil(rows.length / perPage));
  for (let p = 0; p < total; p++) {
    const ops: string[] = ['BT', '/F2 13 Tf', `${M} ${H - M - 4} Td`, `(${pdfText(title)}) Tj`, 'ET',
      'BT', '/F1 7 Tf', `${W - M - 120} ${H - M - 2} Td`, `(${pdfText(`Page ${p + 1} of ${total} - ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`)}) Tj`, 'ET'];
    let y = H - M - 32;
    ops.push('BT', `/F2 ${FS} Tf`); cols.forEach((c, i) => ops.push(`1 0 0 1 ${M + i * colW} ${y} Tm (${pdfText(fit(c))}) Tj`)); ops.push('ET');
    ops.push(`${M} ${y - 4} m ${W - M} ${y - 4} l 0.5 w S`);
    for (const r of rows.slice(p * perPage, (p + 1) * perPage)) {
      y -= LINE;
      ops.push('BT', `/F1 ${FS} Tf`); cols.forEach((c, i) => ops.push(`1 0 0 1 ${M + i * colW} ${y} Tm (${pdfText(fit(cell(r[c])))}) Tj`)); ops.push('ET');
    }
    if (!rows.length) ops.push('BT', '/F1 10 Tf', `${M} ${y - 20} Td`, '(No rows.) Tj', 'ET');
    pages.push(ops.join('\n'));
  }
  // objects: 1 catalog, 2 pages, 3 F1, 4 F2, then (content, page) pairs
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  pages.forEach((content, i) => {
    objs.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
