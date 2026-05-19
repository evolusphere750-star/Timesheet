CREATE DATABASE IF NOT EXISTS timesheet_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE timesheet_db;

DROP TABLE IF EXISTS timesheet_entries;
DROP TABLE IF EXISTS holidays;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'employee') NOT NULL DEFAULT 'employee',
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(100),
  phone VARCHAR(20),
  status ENUM('active', 'inactive') DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE timesheet_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  entry_date DATE NOT NULL,
  code ENUM('P', 'M', 'VA', 'CSS') NOT NULL DEFAULT 'P',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY unique_user_date (user_id, entry_date)
);

CREATE TABLE holidays (
  id INT AUTO_INCREMENT PRIMARY KEY,
  holiday_date DATE NOT NULL UNIQUE,
  label VARCHAR(100) NOT NULL
);

INSERT INTO holidays (holiday_date, label) VALUES
('2026-01-01', 'Jour de l\'an'),
('2026-04-06', 'Lundi de Pâques'),
('2026-05-01', 'Fête du Travail'),
('2026-05-08', 'Victoire 1945'),
('2026-05-14', 'Ascension'),
('2026-05-25', 'Lundi de Pentecôte'),
('2026-07-14', 'Fête nationale'),
('2026-08-15', 'Assomption'),
('2026-11-01', 'Toussaint'),
('2026-11-11', 'Armistice 1918'),
('2026-12-25', 'Noël');
