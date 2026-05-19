require('dotenv').config();
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret';

app.use(express.json());

// Serve static frontend files
app.use(express.static(path.join(__dirname, '..', 'public')));

// ─── Auth ──────────────────────────────────────────────────────────────────

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer '))
    return res.status(401).json({ error: 'Non autorisé' });
  try {
    req.user = jwt.verify(header.split(' ')[1], JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expirée' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin')
    return res.status(403).json({ error: 'Accès admin requis' });
  next();
}

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Champs requis' });
    const [rows] = await pool.query(
      'SELECT id, username, password_hash, role, first_name, last_name, status FROM users WHERE username = ?',
      [username]
    );
    if (!rows.length) return res.status(401).json({ error: 'Identifiants incorrects' });
    const user = rows[0];
    if (user.status === 'inactive')
      return res.status(403).json({ error: 'Compte désactivé' });
    if (!await bcrypt.compare(password, user.password_hash))
      return res.status(401).json({ error: 'Identifiants incorrects' });
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, name: `${user.first_name} ${user.last_name}` },
      JWT_SECRET,
      { expiresIn: '12h' }
    );
    res.json({ token, user: { id: user.id, username: user.username, role: user.role, name: user.first_name + ' ' + user.last_name } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.get('/api/auth/me', authenticate, (req, res) => {
  res.json({ id: req.user.id, username: req.user.username, role: req.user.role, name: req.user.name });
});

// ─── Users (admin only) ────────────────────────────────────────────────────

app.get('/api/users', authenticate, adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, role, first_name, last_name, email, phone, status FROM users ORDER BY last_name, first_name'
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.post('/api/users', authenticate, adminOnly, async (req, res) => {
  try {
    const { username, password, first_name, last_name, email, phone, role } = req.body;
    if (!username || !password || !first_name || !last_name)
      return res.status(400).json({ error: 'Champs requis: username, password, first_name, last_name' });
    const hash = await bcrypt.hash(password, 10);
    const [r] = await pool.query(
      'INSERT INTO users (username, password_hash, role, first_name, last_name, email, phone) VALUES (?,?,?,?,?,?,?)',
      [username, hash, role || 'employee', first_name, last_name, email || null, phone || null]
    );
    res.status(201).json({ id: r.insertId, username, role: role || 'employee', first_name, last_name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY')
      return res.status(400).json({ error: 'Nom d\'utilisateur déjà pris' });
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.put('/api/users/:id', authenticate, adminOnly, async (req, res) => {
  try {
    const { password, first_name, last_name, email, phone, status } = req.body;
    const updates = [];
    const params = [];
    if (password) {
      updates.push('password_hash = ?');
      params.push(await bcrypt.hash(password, 10));
    }
    if (first_name) { updates.push('first_name = ?'); params.push(first_name); }
    if (last_name) { updates.push('last_name = ?'); params.push(last_name); }
    if (email !== undefined) { updates.push('email = ?'); params.push(email); }
    if (phone !== undefined) { updates.push('phone = ?'); params.push(phone); }
    if (status) { updates.push('status = ?'); params.push(status); }
    if (!updates.length) return res.status(400).json({ error: 'Rien à mettre à jour' });
    params.push(req.params.id);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.delete('/api/users/:id', authenticate, adminOnly, async (req, res) => {
  try {
    await pool.query('DELETE FROM users WHERE id = ? AND role != ?', [req.params.id, 'admin']);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── Timesheet entries ─────────────────────────────────────────────────────

app.get('/api/timesheet/grid/:year/:month', authenticate, async (req, res) => {
  try {
    const y = parseInt(req.params.year), m = parseInt(req.params.month);
    const isAdmin = req.user.role === 'admin';

    let users;
    if (isAdmin) {
      [users] = await pool.query('SELECT id, first_name, last_name FROM users WHERE status = ? ORDER BY last_name', ['active']);
    } else {
      [users] = await pool.query('SELECT id, first_name, last_name FROM users WHERE id = ?', [req.user.id]);
    }

    const [entries] = await pool.query(
      'SELECT * FROM timesheet_entries WHERE YEAR(entry_date) = ? AND MONTH(entry_date) = ?',
      [y, m]
    );
    const [holidayRows] = await pool.query(
      'SELECT holiday_date FROM holidays WHERE YEAR(holiday_date) = ? AND MONTH(holiday_date) = ?', [y, m]
    );
    const holidays = new Set(holidayRows.map(h => h.holiday_date.toISOString().split('T')[0]));
    const entryMap = {};
    for (const e of entries)
      entryMap[`${e.user_id}-${e.entry_date.toISOString().split('T')[0]}`] = e.code;

    const daysInMonth = new Date(y, m, 0).getDate();
    const grid = users.map(u => {
      const days = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(y, m - 1, d);
        const dateStr = date.toISOString().split('T')[0];
        const dow = date.getDay();
        days.push({
          day: d, date: dateStr,
          code: entryMap[`${u.id}-${dateStr}`] || null,
          isWeekend: dow === 0 || dow === 6,
          isHoliday: holidays.has(dateStr),
        });
      }
      return { ...u, days };
    });
    res.json({ grid, daysInMonth, year: y, month: m });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.post('/api/timesheet/entry', authenticate, async (req, res) => {
  try {
    let { user_id, entry_date, code } = req.body;
    if (req.user.role !== 'admin') user_id = req.user.id;
    if (!user_id || !entry_date || !code)
      return res.status(400).json({ error: 'Champs requis' });
    if (!['P', 'M', 'VA', 'CSS'].includes(code))
      return res.status(400).json({ error: 'Code invalide' });
    await pool.query(
      'INSERT INTO timesheet_entries (user_id, entry_date, code) VALUES (?,?,?) ON DUPLICATE KEY UPDATE code = ?',
      [user_id, entry_date, code, code]
    );
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

app.get('/api/timesheet/summary/:year/:month', authenticate, async (req, res) => {
  try {
    const y = parseInt(req.params.year), m = parseInt(req.params.month);
    const isAdmin = req.user.role === 'admin';

    let rows;
    if (isAdmin) {
      [rows] = await pool.query(`
        SELECT u.id, u.first_name, u.last_name,
          COALESCE(SUM(CASE WHEN te.code='P' THEN 1 ELSE 0 END),0) AS total_p,
          COALESCE(SUM(CASE WHEN te.code='M' THEN 1 ELSE 0 END),0) AS total_m,
          COALESCE(SUM(CASE WHEN te.code='VA' THEN 1 ELSE 0 END),0) AS total_va,
          COALESCE(SUM(CASE WHEN te.code='CSS' THEN 1 ELSE 0 END),0) AS total_css,
          COUNT(te.id) AS total_days
        FROM users u LEFT JOIN timesheet_entries te ON te.user_id=u.id AND YEAR(te.entry_date)=? AND MONTH(te.entry_date)=?
        WHERE u.status='active' GROUP BY u.id ORDER BY u.last_name`, [y, m]);
    } else {
      [rows] = await pool.query(`
        SELECT u.id, u.first_name, u.last_name,
          COALESCE(SUM(CASE WHEN te.code='P' THEN 1 ELSE 0 END),0) AS total_p,
          COALESCE(SUM(CASE WHEN te.code='M' THEN 1 ELSE 0 END),0) AS total_m,
          COALESCE(SUM(CASE WHEN te.code='VA' THEN 1 ELSE 0 END),0) AS total_va,
          COALESCE(SUM(CASE WHEN te.code='CSS' THEN 1 ELSE 0 END),0) AS total_css,
          COUNT(te.id) AS total_days
        FROM users u LEFT JOIN timesheet_entries te ON te.user_id=u.id AND YEAR(te.entry_date)=? AND MONTH(te.entry_date)=?
        WHERE u.id=? GROUP BY u.id`, [y, m, req.user.id]);
    }
    const totalFacturable = rows.reduce((s, r) => s + r.total_p, 0);
    const totalAbsences = rows.reduce((s, r) => s + r.total_m + r.total_va + r.total_css, 0);
    res.json({ rows, totals: { totalFacturable, totalAbsences, daysInMonth: new Date(y, m, 0).getDate() } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── Export ─────────────────────────────────────────────────────────────────

app.get('/api/export/excel/:year/:month', authenticate, async (req, res) => {
  try {
    const y = parseInt(req.params.year), m = parseInt(req.params.month);
    const isAdmin = req.user.role === 'admin';
    const [users] = isAdmin
      ? await pool.query('SELECT id, first_name, last_name FROM users WHERE status=? ORDER BY last_name', ['active'])
      : await pool.query('SELECT id, first_name, last_name FROM users WHERE id=?', [req.user.id]);
    const [entries] = await pool.query('SELECT * FROM timesheet_entries WHERE YEAR(entry_date)=? AND MONTH(entry_date)=?', [y, m]);
    const entryMap = {};
    for (const e of entries) entryMap[`${e.user_id}-${e.entry_date.toISOString().split('T')[0]}`] = e.code;
    const daysInMonth = new Date(y, m, 0).getDate();

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Pointage ${m}_${y}`);
    const header = ['Employé', ...Array.from({ length: daysInMonth }, (_, i) => String(i + 1)), 'P', 'M', 'VA', 'CSS'];
    const hRow = ws.addRow(header);
    hRow.eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } }; });

    for (const u of users) {
      let p = 0, mCount = 0, va = 0, css = 0;
      const rowData = [`${u.first_name} ${u.last_name}`];
      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = new Date(y, m - 1, d).toISOString().split('T')[0];
        const code = entryMap[`${u.id}-${dateStr}`] || '';
        if (code === 'P') p++; else if (code === 'M') mCount++; else if (code === 'VA') va++; else if (code === 'CSS') css++;
        rowData.push(code);
      }
      rowData.push(p, mCount, va, css);
      ws.addRow(rowData);
    }
    ws.columns.forEach(c => c.width = 12);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=pointage_${y}_${m}.xlsx`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur export' });
  }
});

app.get('/api/export/pdf/:year/:month', authenticate, async (req, res) => {
  try {
    const y = parseInt(req.params.year), m = parseInt(req.params.month);
    const isAdmin = req.user.role === 'admin';
    const [users] = isAdmin
      ? await pool.query('SELECT id, first_name, last_name FROM users WHERE status=? ORDER BY last_name', ['active'])
      : await pool.query('SELECT id, first_name, last_name FROM users WHERE id=?', [req.user.id]);
    const [entries] = await pool.query('SELECT * FROM timesheet_entries WHERE YEAR(entry_date)=? AND MONTH(entry_date)=?', [y, m]);
    const entryMap = {};
    for (const e of entries) entryMap[`${e.user_id}-${e.entry_date.toISOString().split('T')[0]}`] = e.code;
    const daysInMonth = new Date(y, m, 0).getDate();
    const monthNames = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

    const doc = new PDFDocument({ margin: 20, size: 'A4', layout: 'landscape' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=pointage_${y}_${m}.pdf`);
    doc.pipe(res);
    doc.fontSize(14).text(`Feuille de pointage - ${monthNames[m - 1]} ${y}`, { align: 'center' });
    doc.moveDown(0.5);

    const colW = daysInMonth > 26 ? 16 : 20;
    const nameW = 110;
    const sumW = 16;
    let yPos = doc.y;
    const rowH = 16;
    doc.fontSize(7);

    doc.text('Employé', 20, yPos);
    let x = 20 + nameW;
    for (let d = 1; d <= daysInMonth; d++) { doc.text(String(d), x, yPos, { width: colW, align: 'center' }); x += colW; }
    for (const label of ['P', 'M', 'VA', 'CSS']) { doc.text(label, x, yPos, { width: sumW, align: 'center' }); x += sumW; }
    yPos += rowH;

    for (const u of users) {
      if (yPos > 520) { doc.addPage(); yPos = 20; }
      x = 20;
      doc.text(`${u.first_name} ${u.last_name}`, x, yPos, { width: nameW });
      x += nameW;
      let p = 0, mc = 0, va = 0, css = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = new Date(y, m - 1, d).toISOString().split('T')[0];
        const code = entryMap[`${u.id}-${dateStr}`] || '';
        if (code === 'P') p++; else if (code === 'M') mc++; else if (code === 'VA') va++; else if (code === 'CSS') css++;
        doc.text(code, x, yPos, { width: colW, align: 'center' });
        x += colW;
      }
      for (const v of [p, mc, va, css]) { doc.text(String(v), x, yPos, { width: sumW, align: 'center' }); x += sumW; }
      yPos += rowH;
    }
    doc.end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur export' });
  }
});

// Serve index.html for all other routes (SPA fallback)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Serveur démarré sur http://localhost:${PORT}`);
});
