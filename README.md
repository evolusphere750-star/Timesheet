# Application de Pointage

Application web de gestion du pointage mensuel. Chaque employé a son propre compte.

## Identifiants

| Rôle | Login | Mot de passe |
|------|-------|-------------|
| Admin | `admin` | `admin123` |
| Employé | `jdupont` | `1234` |
| Employé | `mmartin` | `1234` |
| Employé | `pbernard` | `1234` |

## Installation locale

```bash
# 1. Base de données
mysql -u root -p < database/init.sql

# 2. Backend
cd backend
npm install
node src/seed.js
node src/server.js

# 3. Ouvre http://localhost:5000
```
