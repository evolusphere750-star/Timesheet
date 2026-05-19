const pool = require('../config/db');

exports.getMonth = async (req, res) => {
  try {
    const { year, month } = req.params;
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    if (!yearNum || !monthNum || monthNum < 1 || monthNum > 12) {
      return res.status(400).json({ error: 'Année et mois invalides.' });
    }
    const [rows] = await pool.query(
      `SELECT te.*, w.first_name, w.last_name
       FROM timesheet_entries te
       JOIN workers w ON w.id = te.worker_id
       WHERE YEAR(te.entry_date) = ? AND MONTH(te.entry_date) = ?
       ORDER BY w.last_name ASC, w.first_name ASC, te.entry_date ASC`,
      [yearNum, monthNum]
    );
    res.json(rows);
  } catch (err) {
    console.error('getMonth error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.getMonthGrid = async (req, res) => {
  try {
    const { year, month } = req.params;
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    if (!yearNum || !monthNum || monthNum < 1 || monthNum > 12) {
      return res.status(400).json({ error: 'Année et mois invalides.' });
    }
    const [workers] = await pool.query(
      'SELECT id, first_name, last_name FROM workers WHERE status = ? ORDER BY last_name ASC, first_name ASC',
      ['active']
    );
    const [entries] = await pool.query(
      'SELECT * FROM timesheet_entries WHERE YEAR(entry_date) = ? AND MONTH(entry_date) = ?',
      [yearNum, monthNum]
    );
    const [holidays] = await pool.query(
      'SELECT holiday_date FROM holidays WHERE YEAR(holiday_date) = ? AND MONTH(holiday_date) = ?',
      [yearNum, monthNum]
    );
    const holidaySet = new Set(holidays.map(h => h.holiday_date.toISOString().split('T')[0]));
    const entryMap = {};
    for (const e of entries) {
      const key = `${e.worker_id}-${e.entry_date.toISOString().split('T')[0]}`;
      entryMap[key] = e.code;
    }
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const grid = workers.map(w => {
      const days = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(yearNum, monthNum - 1, d);
        const dateStr = date.toISOString().split('T')[0];
        const dayOfWeek = date.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const isHoliday = holidaySet.has(dateStr);
        const key = `${w.id}-${dateStr}`;
        days.push({
          day: d,
          date: dateStr,
          code: entryMap[key] || null,
          isWeekend,
          isHoliday,
        });
      }
      return { ...w, days };
    });
    res.json({ grid, daysInMonth, year: yearNum, month: monthNum });
  } catch (err) {
    console.error('getMonthGrid error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.upsertEntry = async (req, res) => {
  try {
    const { worker_id, entry_date, code } = req.body;
    if (!worker_id || !entry_date || !code) {
      return res.status(400).json({ error: 'worker_id, entry_date et code requis.' });
    }
    if (!['P', 'M', 'VA', 'CSS'].includes(code)) {
      return res.status(400).json({ error: 'Code invalide. Utilisez P, M, VA ou CSS.' });
    }
    await pool.query(
      `INSERT INTO timesheet_entries (worker_id, entry_date, code)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE code = ?`,
      [worker_id, entry_date, code, code]
    );
    await updateMonthlySummary(worker_id, entry_date);
    res.json({ success: true });
  } catch (err) {
    console.error('upsertEntry error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.bulkUpsert = async (req, res) => {
  try {
    const { entries } = req.body;
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'Tableau entries requis.' });
    }
    const validCodes = ['P', 'M', 'VA', 'CSS'];
    for (const e of entries) {
      if (!e.worker_id || !e.entry_date || !e.code || !validCodes.includes(e.code)) {
        return res.status(400).json({ error: 'Entrée invalide dans le tableau.' });
      }
    }
    for (const e of entries) {
      await pool.query(
        `INSERT INTO timesheet_entries (worker_id, entry_date, code)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE code = ?`,
        [e.worker_id, e.entry_date, e.code, e.code]
      );
      await updateMonthlySummary(e.worker_id, e.entry_date);
    }
    res.json({ success: true, count: entries.length });
  } catch (err) {
    console.error('bulkUpsert error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.getSummary = async (req, res) => {
  try {
    const { year, month } = req.params;
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    const [rows] = await pool.query(
      `SELECT
         w.id, w.first_name, w.last_name,
         COALESCE(SUM(CASE WHEN te.code = 'P' THEN 1 ELSE 0 END), 0) AS total_p,
         COALESCE(SUM(CASE WHEN te.code = 'M' THEN 1 ELSE 0 END), 0) AS total_m,
         COALESCE(SUM(CASE WHEN te.code = 'VA' THEN 1 ELSE 0 END), 0) AS total_va,
         COALESCE(SUM(CASE WHEN te.code = 'CSS' THEN 1 ELSE 0 END), 0) AS total_css,
         COUNT(te.id) AS total_days
       FROM workers w
       LEFT JOIN timesheet_entries te ON te.worker_id = w.id
         AND YEAR(te.entry_date) = ? AND MONTH(te.entry_date) = ?
       WHERE w.status = 'active'
       GROUP BY w.id, w.first_name, w.last_name
       ORDER BY w.last_name ASC, w.first_name ASC`,
      [yearNum, monthNum]
    );
    const totalWorkers = rows.length;
    const totalFacturable = rows.reduce((s, r) => s + r.total_p, 0);
    const totalAbsences = rows.reduce((s, r) => s + r.total_m + r.total_va + r.total_css, 0);
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    res.json({
      rows,
      totals: {
        totalWorkers,
        totalFacturable,
        totalAbsences,
        daysInMonth,
      }
    });
  } catch (err) {
    console.error('getSummary error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

async function updateMonthlySummary(workerId, entryDate) {
  try {
    const date = new Date(entryDate);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const [rows] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN code = 'P' THEN 1 ELSE 0 END), 0) AS total_p,
         COALESCE(SUM(CASE WHEN code = 'M' THEN 1 ELSE 0 END), 0) AS total_m,
         COALESCE(SUM(CASE WHEN code = 'VA' THEN 1 ELSE 0 END), 0) AS total_va,
         COALESCE(SUM(CASE WHEN code = 'CSS' THEN 1 ELSE 0 END), 0) AS total_css,
         COUNT(*) AS total_days
       FROM timesheet_entries
       WHERE worker_id = ? AND YEAR(entry_date) = ? AND MONTH(entry_date) = ?`,
      [workerId, year, month]
    );
    const s = rows[0];
    await pool.query(
      `INSERT INTO monthly_summaries (worker_id, year, month, total_p, total_m, total_va, total_css, total_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_p = VALUES(total_p),
         total_m = VALUES(total_m),
         total_va = VALUES(total_va),
         total_css = VALUES(total_css),
         total_days = VALUES(total_days)`,
      [workerId, year, month, s.total_p, s.total_m, s.total_va, s.total_css, s.total_days]
    );
  } catch (err) {
    console.error('updateMonthlySummary error:', err);
  }
}
