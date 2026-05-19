const pool = require('../config/db');

exports.getAll = async (req, res) => {
  try {
    const { search, status } = req.query;
    let sql = 'SELECT * FROM workers WHERE 1=1';
    const params = [];
    if (search) {
      sql += ' AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }
    sql += ' ORDER BY last_name ASC, first_name ASC';
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error('getAll workers error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.getById = async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM workers WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Travailleur introuvable.' });
    res.json(rows[0]);
  } catch (err) {
    console.error('getById worker error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.create = async (req, res) => {
  try {
    const { first_name, last_name, email, phone, status, hire_date } = req.body;
    if (!first_name || !last_name) {
      return res.status(400).json({ error: 'Prénom et nom requis.' });
    }
    const [result] = await pool.query(
      'INSERT INTO workers (first_name, last_name, email, phone, status, hire_date) VALUES (?, ?, ?, ?, ?, ?)',
      [first_name, last_name, email || null, phone || null, status || 'active', hire_date || null]
    );
    const [rows] = await pool.query('SELECT * FROM workers WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('create worker error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.update = async (req, res) => {
  try {
    const { first_name, last_name, email, phone, status, hire_date } = req.body;
    const [existing] = await pool.query('SELECT * FROM workers WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ error: 'Travailleur introuvable.' });
    await pool.query(
      'UPDATE workers SET first_name = ?, last_name = ?, email = ?, phone = ?, status = ?, hire_date = ? WHERE id = ?',
      [
        first_name || existing[0].first_name,
        last_name || existing[0].last_name,
        email !== undefined ? email : existing[0].email,
        phone !== undefined ? phone : existing[0].phone,
        status || existing[0].status,
        hire_date !== undefined ? hire_date : existing[0].hire_date,
        req.params.id
      ]
    );
    const [rows] = await pool.query('SELECT * FROM workers WHERE id = ?', [req.params.id]);
    res.json(rows[0]);
  } catch (err) {
    console.error('update worker error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};

exports.remove = async (req, res) => {
  try {
    const [existing] = await pool.query('SELECT * FROM workers WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ error: 'Travailleur introuvable.' });
    await pool.query('DELETE FROM workers WHERE id = ?', [req.params.id]);
    res.json({ message: 'Travailleur supprimé avec succès.' });
  } catch (err) {
    console.error('remove worker error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
};
