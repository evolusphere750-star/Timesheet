require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('./db');

async function seed() {
  const hash = await bcrypt.hash('admin123', 10);
  await pool.query(
    `INSERT INTO users (username, password_hash, role, first_name, last_name, email, phone)
     VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE username=username`,
    ['admin', hash, 'admin', 'Admin', 'Principal', 'admin@timesheet.local', '0600000000']
  );
  console.log('✅ Admin créé: admin / admin123');

  const employees = [
    ['jdupont', 'Jean', 'Dupont', 'jean@email.com', '0601020304'],
    ['mmartin', 'Marie', 'Martin', 'marie@email.com', '0605060708'],
    ['pbernard', 'Pierre', 'Bernard', 'pierre@email.com', '0609101112'],
  ];
  for (const [un, fn, ln, em, ph] of employees) {
    const h = await bcrypt.hash('1234', 10);
    await pool.query(
      `INSERT INTO users (username, password_hash, role, first_name, last_name, email, phone, status)
       VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE username=username`,
      [un, h, 'employee', fn, ln, em, ph, 'active']
    );
    console.log(`✅ Employé créé: ${un} / 1234 (${fn} ${ln})`);
  }
  console.log('\n--- Identifiants ---');
  console.log('Admin: admin / admin123');
  console.log('Employés: jdupont / 1234, mmartin / 1234, pbernard / 1234');
  process.exit(0);
}

seed().catch(err => { console.error(err); process.exit(1); });
