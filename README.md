# QR Trainer Attendance System

Production-ready QR attendance for personal trainers, built with Next.js, TailwindCSS, Framer Motion, Vercel serverless APIs, Neon Postgres, and generated PNG QR codes.

## Features

- Auto client check-ins at `/checkin?clientId=...` with no client button click
- Admin dashboard at `/dashboard`
- Client create, soft delete, disable/enable QR access
- PNG QR download per client
- Live check-in feed with 15-second polling
- Manual attendance entries
- Neon Postgres as the primary database
- Structured API responses
- Optional admin token protection for trainer APIs

## Database (Neon Postgres)

1. Create a project at [neon.tech](https://neon.tech) and copy the **pooled** connection string.
2. Put it in `.env.local` as `DATABASE_URL`.
3. Create the tables by running `db/schema.sql` in the Neon SQL Editor, or by running the migration below (it creates the schema too).

Tables: `clients` (one row per client) and `check_ins` (one row per check-in, linked to `clients.client_id`).

### Moving existing data from Google Sheets

Keep the old `GOOGLE_*` variables in `.env.local` alongside `DATABASE_URL`, then run once:

```bash
npm run db:migrate-sheets
```

It upserts every client and imports check-ins (only when `check_ins` is empty, so re-running won't duplicate). Rows it can't import are listed. After that the `GOOGLE_*` variables are no longer needed.

## Environment Variables

Copy `.env.example` to `.env.local` for local development or add the same keys in Vercel.

```bash
DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require
BASE_URL=https://trainer-checkin-system.vercel.app
ADMIN_API_TOKEN=
```

`ADMIN_API_TOKEN` is optional locally, but strongly recommended in production. When set, the dashboard stores the token in browser localStorage and sends it as `x-admin-token`.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000/dashboard`.

## Vercel Deployment

1. Push this project to GitHub.
2. Import the repo into Vercel.
3. Add the environment variables above.
4. Set `BASE_URL` to your Vercel production URL or custom domain.
5. Deploy.

## API Routes

- `POST /api/create-client`
- `POST /api/checkin`
- `PATCH /api/client`
- `DELETE /api/client?clientId=...`
- `POST /api/manual-entry`
- `GET /api/dashboard`
- `POST /api/qr`

All API responses follow:

```json
{ "success": true, "message": "Done", "data": {} }
```

or:

```json
{ "success": false, "error": "Reason" }
```
