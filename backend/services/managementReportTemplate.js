import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { existsSync, readFileSync } from 'node:fs';

const college = 'National Engineering College';
const logo = readFileSync(new URL('../assets/nec-logo.png', import.meta.url));
const excelHeaderRow = 5;
const gridBorder = { style: 'hair', color: { argb: 'FF000000' } };
const cellBorder = { top: gridBorder, right: gridBorder, bottom: gridBorder, left: gridBorder };
const isPercent = label => /%/.test(label);
const isMoney = label => /\(INR\)|^(amount|unit price|daily rate|mess amount|additional charges|bed charges|guest income|newspaper|fine|net amount)$/i.test(label);
const quantity = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 8 });
const currency = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localTimestamp = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});
const PDF_TEXT = 8;
const PAD = 6;

function valueText(value, label) {
  if (value == null || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'number') return String(value);
  if (isMoney(label)) return currency.format(value);
  if (label === 'Batch') return String(value);
  return quantity.format(value) + (isPercent(label) ? '%' : '');
}

function columnLabel(label) {
  return isMoney(label) && !label.includes('(INR)') ? label + ' (INR)' : label;
}

function sections(details, data, { title, scope, note, generatedAt = new Date() }) {
  const metadata = [
    ['Generated', localTimestamp.format(generatedAt) + ' IST'],
    ...scope, ...details,
    ...(note ? [['Source note', note]] : []),
  ];
  return { title, metadata, data };
}

export function managementDocument(tables, options) {
  const [details, data] = tables;
  return sections(details.rows.slice(1), data.rows, options);
}

function reportHeading(sheet, title, count, metadata) {
  const width = Math.max(count, 2);
  for (const [row, text, height, size, bold] of [
    [2, college, 28, 16, true],
    [3, title, 25, 13, true],
    [4, metadata, 22, 10, false],
  ]) {
    sheet.mergeCells(row, 1, row, width);
    const cell = sheet.getCell(row, 1);
    cell.value = text;
    cell.font = { name: 'Calibri', size, bold };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getRow(row).height = height;
  }
}

function excelTable(sheet, headers, rows, { overview = false } = {}) {
  const header = sheet.addRow(headers.map(columnLabel));
  header.height = 27;
  header.eachCell(cell => {
    cell.font = { bold: true };
    cell.border = cellBorder;
    cell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
  });
  const widths = headers.map((label, column) => {
    if (overview) return column === 0 ? 59 : 72;
    const longest = rows.reduce((max, row) => Math.max(max, Math.min(42, String(row[column] ?? '').length)), label.length);
    return Math.min(45, Math.max(13, longest + 3));
  });
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  for (const values of rows) {
    const row = sheet.addRow(values);
    let lines = 1;
    widths.forEach((width, column) => {
      const cell = row.getCell(column + 1);
      const label = overview && column === 1 ? String(values[0]) : headers[column];
      cell.font = { bold: overview && column === 0 };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: typeof cell.value === 'number' ? 'right' : 'left', indent: 1 };
      cell.border = cellBorder;
      if (typeof cell.value === 'number' && isMoney(label)) cell.numFmt = '#,##0.00;(#,##0.00)';
      if (typeof cell.value === 'number' && isPercent(label)) cell.numFmt = '0.00"%"';
      lines = Math.max(lines, ...String(values[column] ?? '').split('\n').map(text => Math.ceil(text.length / (width - 3))));
    });
    row.height = Math.min(405, Math.max(21, 9 + lines * 14));
  }
}

export async function managementWorkbook({ title, metadata, data }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = college;
  workbook.title = title;
  const setup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:' + excelHeaderRow };
  const summary = workbook.addWorksheet('Report details');
  const sheet = workbook.addWorksheet('Report', { pageSetup: setup, views: [{ state: 'frozen', ySplit: excelHeaderRow }] });
  const [headers, ...rows] = data;
  for (const tab of [summary, sheet]) {
    tab.headerFooter.oddFooter = '&RPage &P of &N';
    reportHeading(tab, title, tab === sheet ? headers.length : 2, metadata[0][1] + '  |  ' + rows.length + ' matching rows');
  }
  excelTable(summary, ['Report details', 'Value'], metadata, { overview: true });
  if (headers.length) {
    excelTable(sheet, headers, rows);
    sheet.autoFilter = { from: { row: excelHeaderRow, column: 1 }, to: { row: excelHeaderRow + rows.length, column: headers.length } };
  }
  if (!rows.length) sheet.addRow(['No matching records']);
  const imageId = workbook.addImage({ buffer: logo, extension: 'png' });
  for (const tab of [summary, sheet]) {
    tab.getRow(1).height = 45;
    const columns = Math.max(tab === sheet ? headers.length : 2, 2);
    const widths = Array.from({ length: columns }, (_, i) => Math.round((tab.getColumn(i + 1).width ?? 13) * 7 + 5));
    const extent = { width: 44, height: 50 };
    let offset = (widths.reduce((sum, width) => sum + width, 0) - extent.width) / 2;
    let column = 0;
    while (offset >= widths[column] && column < widths.length - 1) offset -= widths[column++];
    tab.addImage(imageId, { tl: { col: column + offset / widths[column], row: 5 / 60 }, ext: extent, editAs: 'oneCell' });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function columnWidths(headers, rows, width, minimum = headers.map(() => 0)) {
  const weights = headers.map((label, index) => {
    const longest = rows.reduce((max, row) => Math.max(max, Math.min(44, String(row[index] ?? '').length)), label.length);
    return rows.some(row => typeof row[index] === 'number') ? Math.max(11, Math.min(19, longest)) : Math.max(13, longest);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const reserved = minimum.reduce((sum, value) => sum + value, 0);
  return weights.map((weight, i) => reserved < width
    ? minimum[i] + (width - reserved) * weight / total
    : width * weight / total);
}

export async function managementPdf({ title, metadata, data }) {
  const [headers, ...rows] = data;
  const pdf = new PDFDocument({
    size: headers.length > 12 ? 'A3' : 'A4', layout: headers.length > 6 ? 'landscape' : 'portrait', margin: 32,
    bufferPages: true, autoFirstPage: false, info: { Title: title, Author: college },
  });
  const configuredFont = process.env.REPORT_PDF_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  const regular = existsSync(configuredFont) ? configuredFont : 'Helvetica';
  const bold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const heading = regular === 'Helvetica' || !existsSync(bold) ? 'Helvetica-Bold' : bold;
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.once('end', () => resolve(Buffer.concat(chunks)));
    pdf.once('error', reject);
  });
  let y, width, bottom;
  const left = 32;
  const wide = headers.length > 12;

  function page() {
    pdf.addPage();
    width = pdf.page.width - left * 2;
    bottom = pdf.page.height - 53;
    const center = (text, size, top) => {
      pdf.font(heading).fontSize(size).fillColor('black');
      pdf.text(text, left + (width - pdf.widthOfString(text)) / 2, top, { lineBreak: false });
    };
    pdf.image(logo, left + (width - 42) / 2, 26, { fit: [42, 46], align: 'center' });
    center(college, 17, 80);
    center(title, 13, 107);
    y = 140;
  }

  function table(title, labels, records, widths, overview = false) {
    const normal = { lineGap: 1.5 };
    const fontSize = wide ? 9 : PDF_TEXT;
    const padding = wide && !overview ? 4 : PAD;
    const options = index => ({ ...normal, width: widths[index] - 2 * padding });
    const lineHeight = (text, index) => pdf.heightOfString(text || ' ', options(index));
    const headerHeight = () => {
      pdf.font(heading).fontSize(fontSize);
      return Math.max(25, ...labels.map((label, i) => lineHeight(label, i) + 2 * PAD));
    };
    const draw = (values, height, header, numeric = []) => {
      pdf.rect(left, y, width, height).lineWidth(0.35).stroke('black');
      pdf.font(header ? heading : regular).fontSize(fontSize).fillColor('black');
      let x = left;
      for (const [column, value] of values.entries()) {
        if (value) pdf.text(value, x + padding, y + PAD,
          { ...options(column), align: numeric[column] ? 'right' : 'left', height: height - PAD });
        x += widths[column];
        if (column < values.length - 1) pdf.moveTo(x, y).lineTo(x, y + height).stroke('black');
      }
      y += height;
    };
    const start = continued => {
      pdf.font(heading).fontSize(11).fillColor('black').text(title + (continued ? ' (continued)' : ''), left, y, { lineBreak: false });
      y += 19;
      draw(labels, headerHeight(), true);
    };
    if (y + 19 + headerHeight() + 27 > bottom) page();
    start(false);
    const newPage = () => { page(); start(true); };
    records.forEach(row => {
      const numeric = labels.map((_, column) => typeof row[column] === 'number');
      let remaining = labels.map((label, column) => valueText(row[column], overview && column === 1 ? String(row[0]) : label));
      const measure = () => {
        pdf.font(regular).fontSize(fontSize);
        return Math.max(23, ...remaining.map((value, i) => lineHeight(value, i) + 2 * PAD));
      };
      let height = measure();
      if (height > bottom - y) {
        newPage();
        height = measure();
      }
      while (height > bottom - y) {
        const available = bottom - y;
        const portion = remaining.map((text, column) => {
          let low = 0, high = text.length;
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (lineHeight(text.slice(0, mid), column) + PAD * 2 <= available) low = mid;
            else high = mid - 1;
          }
          return text.slice(0, low);
        });
        draw(portion, available, false, numeric);
        remaining = remaining.map((text, column) => text.slice(portion[column].length));
        newPage();
        height = measure();
      }
      draw(remaining, height, false, numeric);
    });
    y += 19;
  }

  page();
  table('Report details', ['Scope / metric', 'Value'], metadata, [width * 0.47, width * 0.53], true);
  if (rows.length) {
    const labels = headers.map(columnLabel);
    const minimum = wide ? labels.map(label => {
      pdf.font(heading).fontSize(9);
      return Math.max(...label.split(/[\s-]+/).map(word => pdf.widthOfString(word))) + 9;
    }) : undefined;
    table('Detailed records', labels, rows, columnWidths(headers, rows, width, minimum));
  }
  else {
    if (y + 20 > bottom) page();
    pdf.font(regular).fontSize(10).fillColor('black').text('No matching records', left, y, { lineBreak: false });
  }
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    const footer = pdf.page.height - 38;
    pdf.font(regular).fontSize(8).fillColor('black');
    const number = 'Page ' + (i + 1) + ' of ' + range.count;
    pdf.text(number, left + width - pdf.widthOfString(number), footer, { lineBreak: false });
  }
  pdf.end();
  return finished;
}
