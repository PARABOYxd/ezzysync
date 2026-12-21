# EzzySync — Deployment & Developer Guide

Sabhi apps (`Website`, `CRM`, `Admin`) ke **Dev** aur **Production** environments 100% auto-deploy par set hain. Developer ko sirf Git `pull` aur `push` karna hai.

---

## 1. Live URLs (Prod vs Dev)

| App / Service | Production (`main` branch) | Dev / Staging (`dev` branch) |
| :--- | :--- | :--- |
| **Marketing Website (`landing/`)** | https://www.ezzysync.com | https://preview.ezzysync.com |
| **Customer CRM (`frontend/`)** | https://app.ezzysync.com | https://dev.ezzysync.com |
| **CRM Backend (`backend/`)** | https://ezzysync-production.up.railway.app | https://ezzysync.onrender.com |
| **Admin Panel (`AdminFE/`)** | https://ezzysync.vercel.app | https://dev-admin.ezzysync.com |
| **Admin Backend (`AdminBE/`)** | https://stunning-emotion-production.up.railway.app | https://ezzysync-admin-dev.onrender.com |

*(Note: Dev backends Render free tier par hain — 15 min idle ke baad pehla request ~40–50s leta hai wake hone mein.)*

---

## 2. Kahan Kya Deploy Hai & Config

| App | Host | Branch | Root Dir | Database / Key Env |
| :--- | :--- | :--- | :--- | :--- |
| **Website (Prod & Dev)** | Vercel (`ezzysync-website`) | `main` / `dev` | `landing` | Deployment Protection OFF<br>• Prod `NEXT_PUBLIC_CRM_URL` → `https://app.ezzysync.com`<br>• Preview (`dev`) `NEXT_PUBLIC_CRM_URL` → `https://dev.ezzysync.com` |
| **CRM Frontend (Prod & Dev)** | Vercel (`ezzysync-frontend`) | `main` / `dev` | `frontend` | `VITE_API_URL` split:<br>• Prod → `https://ezzysync-production.up.railway.app/api`<br>• Preview (`dev`) → `https://ezzysync.onrender.com/api` |
| **Admin Frontend (Prod & Dev)** | Vercel (`ezzysync`) | `main` / `dev` | `AdminFE` | `AdminFE/vercel.json` SPA rewrites; `VITE_API_BASE` split:<br>• Prod → `https://stunning-emotion-production.up.railway.app/api`<br>• Preview (`dev`) → `https://ezzysync-admin-dev.onrender.com/api` |
| **CRM Backend (Prod)** | Railway (`ezzysync`) | `main` | `backend` | Railway `Postgres`, `FRONTEND_URL=https://app.ezzysync.com` |
| **Admin Backend (Prod)** | Railway (`stunning-emotion`) | `main` | `AdminBE` | Railway `Postgres`, `ALLOWED_ORIGINS=https://ezzysync.vercel.app,https://admin.ezzysync.com` |
| **CRM Backend (Dev)** | Render (`ezzysync`) | `dev` | `backend` | Neon Free `ezzysync-dev` (`PGSSL=true`), `FRONTEND_URL=https://dev.ezzysync.com` |
| **Admin Backend (Dev)** | Render (`ezzysync-admin-dev`) | `dev` | `AdminBE` | Neon Free `ezzysync-dev` (`DATABASE_URL`, `PGSSL=true`, `JWT_SECRET`, `ALLOWED_ORIGINS=https://dev-admin.ezzysync.com`) |

### Local Ports
- `landing/`: `:3000`
- `backend/`: `:5001`
- `frontend/`: `:5173`
- `AdminBE/`: `:5005`
- `AdminFE/`: `:5175` (`AdminFE/.env` → `VITE_API_BASE=http://localhost:5005/api`)

### DNS (Hostinger — `ezzysync.com`)
- `@` (`A`) → `216.198.79.1` (`ezzysync.com` → `www.ezzysync.com`)
- `www` (`CNAME`) → `cname.vercel-dns.com`
- `app`, `dev`, `dev-admin`, `preview` (`CNAME`) → `a06749aa2d44a5c9.vercel-dns-017.com`

---

## 3. Developer Workflow (Sirf Pull & Push)

### A. Dev par kaam & test karne ke liye (`dev` branch)
```bash
git checkout dev
git pull origin dev
# apna code edit karo
git add .
git commit -m "fix: your message"
git push origin dev
```
Push ke **1–2 minute** baad yahan check karo:
- Website: https://preview.ezzysync.com
- CRM: https://dev.ezzysync.com
- Admin: https://dev-admin.ezzysync.com

---

### B. Production par live karne ke liye (`main` branch)
Jab Dev par sab test pass ho jaaye, tab `dev` ko `main` mein merge karke push karo:
```bash
git checkout main
git pull origin main
git merge dev
git push origin main
```
Push ke **1–2 minute** baad Production live update ho jayega:
- Website: https://www.ezzysync.com
- CRM: https://app.ezzysync.com
- Admin: https://ezzysync.vercel.app
