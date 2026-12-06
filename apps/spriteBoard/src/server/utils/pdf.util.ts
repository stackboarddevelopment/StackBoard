interface DesignsAnalyticsPdfLabels {
  colClicks: string;
  colCtr: string;
  colDesign: string;
  colImpressions: string;
  colUrl: string;
  colVisits: string;
  footerPage: string;
  generatedAt: string;
  summaryClicks: string;
  summaryDesigns: string;
  summaryImpressions: string;
  summaryVisits: string;
  title: string;
}

interface DesignsAnalyticsPdfRow {
  canvasName: string;
  clicks: number;
  dimensionsLabel: string;
  impressions: number;
  linkUrl: string | null;
  title: string;
  visits: number;
}

interface DesignsAnalyticsPdfInput {
  customerEmail: string;
  customerName: string;
  generatedAtIso: string;
  labels?: Partial<DesignsAnalyticsPdfLabels>;
  rows: DesignsAnalyticsPdfRow[];
}

const DEFAULT_LABELS: DesignsAnalyticsPdfLabels = {
  colClicks: 'Clicks',
  colCtr: 'CTR',
  colDesign: 'Design / Canvas',
  colImpressions: 'Impressions',
  colUrl: 'URL',
  colVisits: 'Site Visits',
  footerPage: 'Page {page} of {total}',
  generatedAt: 'Generated',
  summaryClicks: 'Total Clicks',
  summaryDesigns: 'Designs',
  summaryImpressions: 'Total Impressions',
  summaryVisits: 'Site Visits',
  title: 'Design Performance Analytics Report',
};

function sanitizePdfText(raw: string, maxLen = 100): string {
  const normalized = raw
    .replace(/\r?\n/g, ' ')
    .replace(/×/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  let result = '';
  for (let i = 0; i < normalized.length && result.length < maxLen; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code >= 32 && code <= 255) {
      result += normalized[i];
    } else if (code > 255) {
      result += '?';
    }
  }
  return result;
}

function escapePdfLiteral(raw: string, maxLen = 100): string {
  const safe = sanitizePdfText(raw, maxLen);
  return safe
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateLabel(raw: string, maxChars: number): string {
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, Math.max(1, maxChars - 3))}...`;
}

function formatCtr(impressions: number, clicks: number): string {
  if (impressions <= 0) return '0.0%';
  return `${((clicks / impressions) * 100).toFixed(1)}%`;
}

function drawTextCmd(
  fontAlias: 'F1' | 'F2',
  size: number,
  x: number,
  y: number,
  colorRgb: [number, number, number],
  text: string,
  maxLen = 100
): string {
  const [r, g, b] = colorRgb;
  return `BT /${fontAlias} ${size} Tf ${r} ${g} ${b} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfLiteral(text, maxLen)}) Tj ET`;
}

function drawRightTextCmd(
  fontAlias: 'F1' | 'F2',
  size: number,
  rightX: number,
  y: number,
  colorRgb: [number, number, number],
  text: string
): string {
  const clean = sanitizePdfText(text, 40);
  const estWidth = clean.length * size * 0.52;
  const x = Math.max(36, rightX - estWidth);
  return drawTextCmd(fontAlias, size, x, y, colorRgb, clean, 40);
}

function buildDesignsAnalyticsPdf(input: DesignsAnalyticsPdfInput): Buffer {
  const labels: DesignsAnalyticsPdfLabels = {
    ...DEFAULT_LABELS,
    ...(input.labels || {}),
  };

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 36;
  const contentWidth = pageWidth - marginX * 2;

  const totalImpressions = input.rows.reduce((sum, r) => sum + r.impressions, 0);
  const totalClicks = input.rows.reduce((sum, r) => sum + r.clicks, 0);
  const totalVisits = input.rows.reduce((sum, r) => sum + r.visits, 0);
  const totalCtr = formatCtr(totalImpressions, totalClicks);

  const rowHeight = 36;
  const firstPageTableTopY = 588;
  const nextPageTableTopY = 766;
  const bottomMarginY = 56;

  const rowsFirstPage = Math.max(1, Math.floor((firstPageTableTopY - 26 - bottomMarginY) / rowHeight));
  const rowsPerNextPage = Math.max(1, Math.floor((nextPageTableTopY - 26 - bottomMarginY) / rowHeight));

  const pagedRows: DesignsAnalyticsPdfRow[][] = [];
  if (input.rows.length === 0) {
    pagedRows.push([]);
  } else {
    pagedRows.push(input.rows.slice(0, rowsFirstPage));
    let cursor = rowsFirstPage;
    while (cursor < input.rows.length) {
      pagedRows.push(input.rows.slice(cursor, cursor + rowsPerNextPage));
      cursor += rowsPerNextPage;
    }
  }

  const totalPages = pagedRows.length;
  const formattedDate = input.generatedAtIso.replace('T', ' ').slice(0, 19);

  const colDesignX = marginX + 10;
  const colUrlX = marginX + 188;
  const colImpRightX = marginX + 368;
  const colClicksRightX = marginX + 422;
  const colVisitsRightX = marginX + 478;
  const colCtrRightX = marginX + contentWidth - 10;

  const pageStreams: string[] = pagedRows.map((rowsChunk, pageIdx) => {
    const cmds: string[] = [];
    const isFirstPage = pageIdx === 0;

    if (isFirstPage) {
      cmds.push(`0.067 0.094 0.153 rg ${marginX} ${pageHeight - 122} ${contentWidth} 86 re f`);
      cmds.push(drawTextCmd('F2', 18, marginX + 18, pageHeight - 66, [1, 1, 1], 'SpriteBoard'));
      cmds.push(drawTextCmd('F1', 11, marginX + 18, pageHeight - 86, [0.82, 0.85, 0.9], labels.title, 90));
      cmds.push(
        drawTextCmd(
          'F1',
          9,
          marginX + 18,
          pageHeight - 104,
          [0.7, 0.74, 0.8],
          `${input.customerName} (${input.customerEmail})  |  ${labels.generatedAt}: ${formattedDate} UTC`,
          110
        )
      );

      const cardGap = 10;
      const cardWidth = (contentWidth - cardGap * 3) / 4;
      const cardY = pageHeight - 216;
      const cardH = 74;

      const summaryCards = [
        { label: labels.summaryDesigns, value: String(input.rows.length) },
        { label: labels.summaryImpressions, value: String(totalImpressions) },
        { label: labels.summaryClicks, value: `${totalClicks} (${totalCtr})` },
        { label: labels.summaryVisits, value: String(totalVisits) },
      ];

      summaryCards.forEach((card, idx) => {
        const cx = marginX + idx * (cardWidth + cardGap);
        cmds.push(`0.976 0.980 0.984 rg 0.898 0.906 0.922 RG 1 w ${cx.toFixed(2)} ${cardY.toFixed(2)} ${cardWidth.toFixed(2)} ${cardH} re B`);
        cmds.push(drawTextCmd('F1', 8.5, cx + 10, cardY + 50, [0.42, 0.45, 0.5], truncateLabel(card.label, 22), 30));
        cmds.push(drawTextCmd('F2', 14, cx + 10, cardY + 22, [0.067, 0.094, 0.153], card.value, 24));
      });
    }

    const tableTopY = isFirstPage ? firstPageTableTopY : nextPageTableTopY;
    const headerH = 26;
    const headerBottomY = tableTopY - headerH;

    cmds.push(`0.953 0.957 0.965 rg ${marginX} ${headerBottomY.toFixed(2)} ${contentWidth} ${headerH} re f`);
    cmds.push(`0.898 0.906 0.922 RG 1 w ${marginX} ${headerBottomY.toFixed(2)} m ${marginX + contentWidth} ${headerBottomY.toFixed(2)} l S`);

    const headerTextY = headerBottomY + 9;
    cmds.push(drawTextCmd('F2', 8.5, colDesignX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colDesign, 28), 32));
    cmds.push(drawTextCmd('F2', 8.5, colUrlX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colUrl, 20), 24));
    cmds.push(drawRightTextCmd('F2', 8.5, colImpRightX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colImpressions, 14)));
    cmds.push(drawRightTextCmd('F2', 8.5, colClicksRightX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colClicks, 10)));
    cmds.push(drawRightTextCmd('F2', 8.5, colVisitsRightX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colVisits, 12)));
    cmds.push(drawRightTextCmd('F2', 8.5, colCtrRightX, headerTextY, [0.3, 0.33, 0.39], truncateLabel(labels.colCtr, 8)));

    let rowTopY = headerBottomY;
    rowsChunk.forEach((row, rIdx) => {
      const rowBottomY = rowTopY - rowHeight;
      if (rIdx % 2 === 1) {
        cmds.push(`0.985 0.988 0.992 rg ${marginX} ${rowBottomY.toFixed(2)} ${contentWidth} ${rowHeight} re f`);
      }
      cmds.push(`0.92 0.93 0.95 RG 0.6 w ${marginX} ${rowBottomY.toFixed(2)} m ${marginX + contentWidth} ${rowBottomY.toFixed(2)} l S`);

      const titleLine = truncateLabel(row.title || row.canvasName, 30);
      const subLine = truncateLabel(`${row.canvasName} (${row.dimensionsLabel})`, 34);
      const urlText = truncateLabel(row.linkUrl || '-', 24);
      const ctrText = formatCtr(row.impressions, row.clicks);

      cmds.push(drawTextCmd('F2', 9, colDesignX, rowBottomY + 21, [0.067, 0.094, 0.153], titleLine, 34));
      cmds.push(drawTextCmd('F1', 7.5, colDesignX, rowBottomY + 9, [0.42, 0.45, 0.5], subLine, 38));
      cmds.push(drawTextCmd('F1', 8, colUrlX, rowBottomY + 15, [0.22, 0.25, 0.32], urlText, 28));
      cmds.push(drawRightTextCmd('F2', 9, colImpRightX, rowBottomY + 15, [0.067, 0.094, 0.153], String(row.impressions)));
      cmds.push(drawRightTextCmd('F2', 9, colClicksRightX, rowBottomY + 15, [0.067, 0.094, 0.153], String(row.clicks)));
      cmds.push(drawRightTextCmd('F2', 9, colVisitsRightX, rowBottomY + 15, [0.067, 0.094, 0.153], String(row.visits)));
      cmds.push(drawRightTextCmd('F1', 9, colCtrRightX, rowBottomY + 15, [0.3, 0.33, 0.39], ctrText));

      rowTopY = rowBottomY;
    });

    const footerText = labels.footerPage
      .replace('{page}', String(pageIdx + 1))
      .replace('{total}', String(totalPages));
    cmds.push(drawTextCmd('F1', 8, marginX, 28, [0.5, 0.54, 0.6], `SpriteBoard  |  ${footerText}`, 80));

    return cmds.join('\n');
  });

  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogObjId = addObj('');
  const pagesObjId = addObj('');
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageObjIds: number[] = [];
  for (const stream of pageStreams) {
    const streamByteLen = Buffer.byteLength(stream, 'latin1');
    const contentId = addObj(`<< /Length ${streamByteLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageObjIds.push(pageId);
  }

  objects[catalogObjId - 1] = `<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`;
  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [0];
  let currentOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(currentOffset);
    const objStr = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    const objBuf = Buffer.from(objStr, 'latin1');
    chunks.push(objBuf);
    currentOffset += objBuf.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

export {
  buildDesignsAnalyticsPdf
};

export type {
  DesignsAnalyticsPdfInput,
  DesignsAnalyticsPdfLabels,
  DesignsAnalyticsPdfRow
};
