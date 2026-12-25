import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { exportReportTables, reportCsv, reportPdf, reportWorkbook } from '../services/managementReports.js';

test('all export formats use the same filtered and sorted report rows', async () => {
  const report = { summary: [['Month', '2026-12']], rows: [
    { Student: 'Alice', Department: 'CSE', Present: 12 },
    { Student: 'Ben', Department: 'EEE', Present: 16 },
    { Student: 'Carol', Department: 'CSE', Present: 20 },
    { Student: 'David', Department: 'CSE', Present: 3 },
  ] };
  const tables = exportReportTables(report, { filters: { Department: { values: ['CSE'] }, Present: { min: 10 } },
    sort: { field: 'Present', order: 'descend' } });
  assert.deepEqual(tables[1].rows, [
    ['Student', 'Department', 'Present'], ['Carol', 'CSE', 20], ['Alice', 'CSE', 12],
  ]);
  assert.match(reportCsv(tables).toString(), /"Carol","CSE","20"\r\n"Alice","CSE","12"$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await reportWorkbook(tables));
  assert.equal(workbook.getWorksheet('Report').getCell('A2').value, 'Carol');
  assert.equal(workbook.getWorksheet('Report').getCell('C3').value, 12);
  assert.match((await reportPdf(tables, 'Attendance Report')).subarray(0, 8).toString(), /^%PDF-/);
});

test('CSV protects formula-shaped strings and retains numeric negative amounts', () => {
  const csv = reportCsv([{ rows: [['=1+1', -25, 'Hello, "world"']] }]).toString();
  assert.equal(csv, '\uFEFF"\'=1+1","-25","Hello, ""world"""');
});

test('professional workbook has a branded overview and a filterable data grid', async () => {
  const { managementDocument, managementWorkbook, managementPdf } = await import('../services/managementReportTemplate.js');
  const tables = exportReportTables({ summary: [['Monthly expenses (INR)', 1200]], rows: [
    { Category: 'Vegetables', Amount: 947.5 }, { Category: 'Milk', Amount: 252.5 },
  ] }, { sort: { field: 'Amount', order: 'descend' } });
  const document = managementDocument(tables, { title: 'Mess Expense Report',
    scope: [['Hostel scope', 'Boys Hostel 1']], generatedAt: new Date('2026-12-21T08:00:00Z') });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await managementWorkbook(document));
  const summary = workbook.getWorksheet('Report details');
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getCell('A2').value, 'National Engineering College');
  assert.equal(sheet.getCell('A2').alignment.horizontal, 'center');
  assert.equal(sheet.getCell('A5').fill?.pattern, 'none');
  assert.equal(sheet.getCell('A5').border.bottom.style, 'hair');
  assert.equal(sheet.headerFooter.oddFooter, '&RPage &P of &N');
  assert.equal(summary.getCell('B7').value, 'Boys Hostel 1');
  assert.equal(sheet.getCell('B5').value, 'Amount (INR)');
  assert.equal(sheet.getCell('B6').value, 947.5);
  assert.match(sheet.getCell('B6').numFmt, /0\.00/);
  assert.equal(sheet.views[0].ySplit, 5);
  assert.ok(sheet.autoFilter);
  assert.equal(sheet.getImages().length, 1);
  assert.equal(summary.getImages().length, 1);
  assert.equal((await managementPdf(document)).subarray(0, 5).toString(), '%PDF-');
});

test('professional template accepts empty, wide and multi-page reports', async () => {
  const { managementDocument, managementPdf } = await import('../services/managementReportTemplate.js');
  for (const rows of [[], Array.from({ length: 70 }, (_, i) => ({
    Month: '2026-12', Student: 'Sample student ' + i, 'Roll number': 'DEMO' + i, Department: 'Computer Science and Engineering',
    Batch: 2024, College: 'NEC', Gender: 'Male', Hostel: 'Boys Hostel 1', Room: 'G101', Present: 24, Absent: 1,
    'Approved leave': 2, 'On duty': 1, Unmarked: 2, 'Attendance %': 96.15, 'Consecutive absent days': 1,
    'Imported monthly man-days': null,
  }))]) {
    const tables = exportReportTables({ summary: [], rows }, {});
    const buffer = await managementPdf(managementDocument(tables, { title: 'Attendance Report', scope: [] }));
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    if (rows.length) assert.ok(Number(buffer.toString('latin1').match(/\/Count (\d+)/)?.[1]) > 1);
  }
});
