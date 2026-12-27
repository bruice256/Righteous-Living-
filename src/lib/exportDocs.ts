import JSZip from 'jszip';

export function downloadBlobFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.dataset.external = 'true';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export function exportTextAsTxt(text: string, filename = 'transcript.txt'): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  downloadBlobFile(blob, filename.endsWith('.txt') ? filename : `${filename}.txt`);
}

export function exportTextAsSrt(text: string, filename = 'transcript.srt'): void {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const srtBlocks: string[] = [];
  const tsPattern = /^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,](\d{1,3}))?\]?\s*[-–:]?\s*(.*)$/;

  const fmt = (sec: number): string => {
    const clamped = Math.max(0, sec);
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = Math.floor(clamped % 60);
    const ms = Math.floor((clamped - Math.floor(clamped)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  let hasTimestamps = false;
  const parsed: { start: number; text: string }[] = [];

  for (const line of lines) {
    const m = tsPattern.exec(line);
    if (m && m[5]) {
      hasTimestamps = true;
      const a = Number(m[1]);
      const b = Number(m[2]);
      const c = m[3] !== undefined ? Number(m[3]) : undefined;
      const startSec = c !== undefined ? a * 3600 + b * 60 + c : a * 60 + b;
      parsed.push({ start: startSec, text: m[5].trim() });
    }
  }

  if (hasTimestamps && parsed.length > 0) {
    parsed.forEach((entry, idx) => {
      const end = idx < parsed.length - 1 ? Math.max(entry.start + 1, parsed[idx + 1].start) : entry.start + 4;
      srtBlocks.push(`${idx + 1}\n${fmt(entry.start)} --> ${fmt(end)}\n${entry.text}`);
    });
  } else {
    // Auto-split evenly into readable ~4-second subtitle cues
    const sentences = text
      .split(/(?<=[.!?])\s+|\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let cursor = 0;
    sentences.forEach((seg, idx) => {
      const words = seg.split(/\s+/).length;
      const dur = Math.max(2.5, Math.min(8, words * 0.42));
      srtBlocks.push(`${idx + 1}\n${fmt(cursor)} --> ${fmt(cursor + dur)}\n${seg}`);
      cursor += dur;
    });
  }

  const blob = new Blob([srtBlocks.join('\n\n') + '\n'], { type: 'text/plain;charset=utf-8' });
  downloadBlobFile(blob, filename.endsWith('.srt') ? filename : `${filename}.srt`);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a real Microsoft Word (.docx) OOXML file 100% client-side using JSZip.
 */
export async function exportTextAsDocx(title: string, text: string, filename = 'transcript.docx'): Promise<void> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );

  const paragraphs = [title, '', ...text.split(/\r?\n/)];
  const bodyXml = paragraphs
    .map((p, idx) => {
      const isTitle = idx === 0;
      const runProps = isTitle ? '<w:rPr><w:b/><w:sz w:val="34"/><w:color w:val="1A73E8"/></w:rPr>' : '<w:rPr><w:sz w:val="22"/></w:rPr>';
      return `<w:p><w:r>${runProps}<w:t xml:space="preserve">${escapeXml(p)}</w:t></w:r></w:p>`;
    })
    .join('');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>
</w:document>`,
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  downloadBlobFile(blob, filename.endsWith('.docx') ? filename : `${filename}.docx`);
}

function pdfEscape(str: string): string {
  // Convert to safe ASCII/Latin1 printable text for built-in Helvetica PDF font
  const safe = str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ');
  return safe.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapTextLines(text: string, maxChars = 84): string[] {
  const out: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      out.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length <= maxChars) {
        current = (current + ' ' + w).trim();
      } else {
        if (current) out.push(current);
        current = w.slice(0, maxChars);
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/**
 * Generates a real multi-page PDF 1.4 file 100% client-side with zero external dependencies.
 */
export function exportTextAsPdf(title: string, text: string, filename = 'transcript.pdf'): void {
  const lines = [title, '—'.repeat(Math.min(48, Math.max(12, title.length))), '', ...wrapTextLines(text, 82)];
  const linesPerPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['(Empty transcript)']);

  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  // 1: Catalog, 2: Pages placeholder, 3: Font
  addObj(''); // 1
  addObj(''); // 2
  const fontObjNum = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const pageIds: number[] = [];
  for (const pageLines of pages) {
    const streamParts = ['BT', '/F1 11 Tf', '50 750 Td', '15 TL'];
    pageLines.forEach((ln, idx) => {
      if (idx === 0) streamParts.push(`(${pdfEscape(ln)}) Tj`);
      else streamParts.push(`T* (${pdfEscape(ln)}) Tj`);
    });
    streamParts.push('ET');
    const streamStr = streamParts.join('\n');
    const contentId = addObj(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  downloadBlobFile(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
