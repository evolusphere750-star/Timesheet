# Déploiement Railway — Version simplifiée

## Architecture

Un seul service suffit (le backend sert aussi les fichiers HTML statiques) :

```
timesheet-app/
├── backend/
│   ├── public/index.html    ← interface web complète
│   └── src/server.js        ← API + fichiers statiques
├── database/init.sql
└── package.json
```

## 1. Push sur GitHub

```bash
git init
git add .
git commit -m "Initial commit"
gh repo create timesheet --public --push --source=.
```
Ou crée le repo sur github.com puis :
```bash
git remote add origin https://github.com/ton-pseudo/timesheet.git
git branch -M main
git push -u origin main
```

## 2. Railway

1. Va sur https://railway.app → **New Project** → **Deploy from GitHub repo**
2. Choisis ton repo
3. Railway détecte automatiquement Node.js

### Variables d'environnement

Dans **Settings → Variables**, ajoute :

| Variable | Valeur |
|----------|--------|
| `PORT` | 5000 |
| `JWT_SECRET` | `une_cle_secrete_longue_et_aleatoire` |
| `DB_HOST` | *(voir ci-dessous)* |
| `DB_USER` | `root` |
| `DB_PASSWORD` | *(voir ci-dessous)* |
| `DB_NAME` | `timesheet_db` |

### Base de données

**New → Database → Add MySQL**

Une fois créé, clique sur le plugin → **Connect** → copie le `Host` et `Password`.

### Initialisation

Va dans l'onglet **MySQL → Query** et exécute :

1. Le contenu de `database/init.sql`
2. Puis :
```sql
INSERT INTO users (username, email, password_hash, role, first_name, last_name)
VALUES ('admin', 'admin@timesheet.local', '$2a$10$NtpwGo0u8U.fnQk30aV5POyarjOWjg/1MCWpAw6ExdliOt7WW88iq', 'admin', 'Admin', 'Principal');
```

### Mise à jour

```bash
git add .
git commit -m "modifications"
git push
```

Railway redéploie automatiquement.
