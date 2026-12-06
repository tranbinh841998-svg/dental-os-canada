# DENTAL OS — Dental Clinic Management Platform

**DENTAL OS** is an internal web application for Canadian dental clinics. It supports patient intake, scheduling across multiple operatories, patient records, FDI dental charting for 32 permanent and 20 primary teeth, treatment plans, billing in Canadian dollars (CAD), and four staff roles with role-based access control (RBAC).

## 1. Architecture and storage

- **Frontend** — React 19, TypeScript, Tailwind CSS v4, React Router, Recharts, and Lucide Icons. The interface supports light and dark modes and uses Lato for headings and Noto Sans for body text.
- **Backend** — Express exposes a REST API at `/api/*`. It hashes passwords with `crypto.scrypt` and random salts, signs sessions with HMAC-SHA256, enforces access rules on the server, checks scheduling conflicts, and records audit events.
- **Storage** — The local demo uses synthetic data in `.data/dental-os-store.json` and stores attachments in `.data/uploads/`. The Cloudflare Worker configuration uses a Durable Object for staging storage.

## 2. Demo accounts

The shared demo password is `DentalOS@2026`. You can also select a demo account from the sign-in page.

| Role | Email | Default access |
| --- | --- | --- |
| Clinic owner | `dr.vance@dentalos.ca` | Manage clinic settings, staff, permissions, and billing. |
| Dentist | `dr.chen@dentalos.ca` | View assigned visits and patient charts, record findings in the FDI chart, and manage treatment and follow-up. |
| Receptionist | `frontdesk@dentalos.ca` | Manage appointments, check in patients, review handovers, collect payments, and check out visits. |
| Dental assistant | `assistant@dentalos.ca` | View the schedule and support clinical teams by updating treatment steps. |

## 3. Install and run locally

```bash
# Install dependencies
npm install

# Start the development server on port 3000
npm run dev

# Run TypeScript checks and create a production build
npm run lint
npm run build
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## 4. Run tests

The `node:test` suites cover access control, appointment conflicts, invoice balances, FDI dental charts, and the dentist and front desk workflows. The API tests use synthetic patient data.

```bash
npx --yes tsx --test src/shared/domain.test.ts src/server/doctorWorkflow.test.ts
```

## 5. Deployment and database schema

Cloudflare staging is configured in [`wrangler.jsonc`](wrangler.jsonc). Build the frontend with `npm run build` before deploying. Configure `SESSION_SECRET` with a random value of at least 32 characters in the Worker environment. See [`.env.example`](.env.example) for the optional email and Google sign-in settings.

To serve the build with Express, set `NODE_ENV=production` and run `npm start`. Set `PORT` to change the default port of `3000`.

[`database/schema.sql`](database/schema.sql) provides a PostgreSQL reference schema with 25 tables, indexes, and sample row-level security policies. Connecting the application to PostgreSQL, including Supabase or Cloud SQL, requires a storage adapter.
