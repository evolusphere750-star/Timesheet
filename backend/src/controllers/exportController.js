const pool = require('../config/db');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

exports.exportExcel = async (req, res) => {
  try {
    const { year, month } = req.params;
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    const { grid, daysInMonth } = await getGridData(yearNum, monthNum);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Pointage_${monthNum}_${yearNum}`);
    const monthName = getMonthName(monthNum);
    sheet.mergeCells('A1', 'B1');
    sheet.getCell('A1').value = `Feuille de pointage - ${monthName} ${yearNum}`;
    sheet.getCell('A1').font = { bold: true, size: 14 };
    const headerRow = ['Travailleur', ...Array.from({ length: daysInMonth }, (_, i) => String(i + 1)), 'Total P', 'M', 'VA', 'CSS'];
    const headerCells = sheet.addRow(headerRow);
    headerCells.eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } }; });
    for (const w of grid) {
      const row = [`${w.first_name} ${w.last_name}`, ...w.days.map(d => d.code || ''), w.summary.total_p, w.summary.total_m, w.summary.total_va, w.summary.total_css];
      const dataRow = sheet.addRow(row);
      for (let i = 0; i < w.days.length; i++) {
        const cell = dataRow.getCell(i + 2);
        if (w.days[i].isWeekend) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
        else if (w.days[i].isHoliday) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3CD' } };
      }
    }
    sheet.columns.forEach(c => c.width = 15);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=pointage_${yearNum}_${monthNum}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('exportExcel error:', err);
    res.status(500).json({ error: 'Erreur lors de l\'export Excel.' });
  }
};

exports.exportPDF = async (req, res) => {
  try {
    const { year, month } = req.params;
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    const { grid, daysInMonth, holidays } = await getGridData(yearNum, monthNum);
    const monthName = getMonthName(monthNum);
    const doc = new PDFDocument({ margin: 20, size: 'A4', layout: 'landscape' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=pointage_${yearNum}_${monthNum}.pdf`);
    doc.pipe(res);
    doc.fontSize(14).text(`Feuille de pointage - ${monthName} ${yearNum}`, { align: 'center' });
    doc.moveDown(0.5);
    const colWidth = daysInMonth > 25 ? 18 : 22;
    const startX = 20;
    let y = doc.y;
    const rowHeight = 18;
    const nameWidth = 120;
    doc.fontSize(7);
    doc.text('Travailleur', startX, y, { width: nameWidth });
    let x = startX + nameWidth;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(yearNum, monthNum - 1, d);
      const dayOfWeek = date.getDay();
      const dateStr = date.toISOString().split('T')[0];
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const isHoliday = holidays.includes(dateStr);
      doc.text(String(d), x, y, { width: colWidth, align: 'center' });
      x += colWidth;
    }
    doc.text('P', x, y, { width: 20, align: 'center' });
    x += 20;
    doc.text('M', x, y, { width: 20, align: 'center' });
    x += 20;
    doc.text('VA', x, y, { width: 20, align: 'center' });
    x += 20;
    doc.text('CSS', x, y, { width: 20, align: 'center' });
    y += rowHeight;
    for (const w of grid) {
      x = startX;
      if (y > 520) { doc.addPage(); y = 20; }
      doc.text(`${w.first_name} ${w.last_name}`, x, y, { width: nameWidth });
      x += nameWidth;
      for (const day of w.days) {
        doc.text(day.code || '', x, y, { width: colWidth, align: 'center' });
        x += colWidth;
      }
      doc.text(String(w.summary.total_p), x, y, { width: 20, align: 'center' });
      x += 20;
      doc.text(String(w.summary.total_m), x, y, { width: 20, align: 'center' });
      x += 20;
      doc.text(String(w.summary.total_va), x, y, { width: 20, align: 'center' });
      x += 20;
      doc.text(String(w.summary.total_css), x, y, { width: 20, align: 'center' });
      y += rowHeight;
    }
    doc.end();
  } catch (err) {
    console.error('exportPDF error:', err);
    res.status(500).json({ error: 'Erreur lors de l\'export PDF.' });
  }
};

async function getGridData(yearNum, monthNum) {
  const [workers] = await pool.query(
    'SELECT id, first_name, last_name FROM workers WHERE status = ? ORDER BY last_name ASC, first_name ASC',
    ['active']
  );
  const [entries] = await pool.query(
    'SELECT * FROM timesheet_entries WHERE YEAR(entry_date) = ? AND MONTH(entry_date) = ?',
    [yearNum, monthNum]
  );
  const [holidayRows] = await pool.query(
    'SELECT holiday_date FROM holidays WHERE YEAR(holiday_date) = ? AND MONTH(holiday_date) = ?',
    [yearNum, monthNum]
  );
  const holidays = holidayRows.map(h => h.holiday_date.toISOString().split('T')[0]);
  const entryMap = {};
  for (const e of entries) {
    const key = `${e.worker_id}-${e.entry_date.toISOString().split('T')[0]}`;
    entryMap[key] = e.code;
  }
  const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const grid = workers.map(w => {
    let total_p = 0, total_m = 0, total_va = 0, total_css = 0;
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(yearNum, monthNum - 1, d);
      const dateStr = date.toISOString().split('T')[0];
      const dayOfWeek = date.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const isHoliday = holidays.includes(dateStr);
      const key = `${w.id}-${dateStr}`;
      const code = entryMap[key] || null;
      if (code === 'P') total_p++;
      else if (code === 'M') total_m++;
      else if (code === 'VA') total_va++;
      else if (code === 'CSS') total_css++;
      days.push({ day: d, date: dateStr, code, isWeekend, isHoliday });
    }
    return { ...w, days, summary: { total_p, total_m, total_va, total_css } };
  });
  return { grid, daysInMonth, holidays };
}

function getMonthName(m) {
  const names = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  return names[m - 1];
}
