# Supabase Setup Guide (CMMS Upgrade)

Follow these steps in your Supabase project before testing locally or deploying.

## 1. Run the SQL Migration
1. Open your Supabase Dashboard → **SQL Editor** → **New query**.
2. Copy the entire contents of [`supabase/schema.sql`](./schema.sql).
3. Click **Run**. The script is safe to re-run (idempotent).

This will:
- Create `public.profiles`, `public.work_order_parts`, and `public.work_order_status_logs`.
- Add new columns to `maintenance_requisitions` (`before_images`, `after_images`, `opened_at`, `in_progress_at`, `pending_parts_at`, `response_time_minutes`, `repair_time_minutes`, `total_downtime_minutes`, `time_since_last_failure_minutes`, audit columns).
- Add security & business-logic triggers (`enforce_requisition_rules`, `log_requisition_status_change`).
- Add atomic RPC functions:
  - `sync_work_order_parts` (deducts/restores spare parts inventory & logs `stock_logs`)
  - `get_public_asset_summary` (safe public read for QR code pages without login)
  - `get_public_asset_list` (safe public asset dropdown on `/request`)
  - `get_technician_options` (populates technician picker)
- Enable Row Level Security (RLS) policies on all tables.
- Create/update Storage buckets: `asset-files` (10 MB) and `maintenance-evidence` (5 MB) with upload policies for `before/` (public + staff) and `after/` (staff only).

## 2. Create / Promote Your First Administrator Account
1. In Supabase Dashboard → **Authentication** → **Users**, either use your existing login email or click **Add user** → **Create new user** (check **Auto Confirm User**).
2. Run this SQL in **SQL Editor** (replace the email with yours):

```sql
INSERT INTO public.profiles (id, email, full_name, role, is_active)
SELECT id, email, split_part(email, '@', 1), 'admin', true
FROM auth.users
WHERE email = 'your-admin@company.com'
ON CONFLICT (id) DO UPDATE
SET role = 'admin', is_active = true;
```

*(Optionally backfill any other existing auth users into `profiles`:)*

```sql
INSERT INTO public.profiles (id, email, full_name, role, is_active)
SELECT id, email, split_part(email, '@', 1), 'engineer', true
FROM auth.users
WHERE id NOT IN (SELECT id FROM public.profiles)
ON CONFLICT (id) DO NOTHING;
```

## 3. Configure Storage (Quick Verification)
Go to **Storage** in Supabase Dashboard and confirm both buckets exist and are **Public**:
- `asset-files` — OEM manuals & electrical schematics
- `maintenance-evidence` — breakdown (`before/`) and completion (`after/`) photo evidence

## 4. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase credentials (**Project Settings** → **API**):

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_ANON_PUBLIC_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Important:**
> - `SUPABASE_SERVICE_ROLE_KEY` is used **only** by the server API route `app/api/users/route.ts` so Administrators and Engineers can create accounts for Technicians securely. **Never** prefix it with `NEXT_PUBLIC_` and **never** commit `.env.local` to GitHub.
> - When scanning QR codes from your phone on the same Wi-Fi, set `NEXT_PUBLIC_APP_URL` to your computer's LAN IP (e.g. `http://192.168.1.50:3000`) or your deployed Vercel URL.

## 5. Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`:
- **Public Request Form (No Login):** `http://localhost:3000/request`
- **Public Asset QR Page (No Login):** `http://localhost:3000/asset/<ASSET_UUID>`
- **Admin / Engineer / Technician Login:** `http://localhost:3000`

## 6. Deployment Checklist (Vercel)
When deploying to Vercel, add the same 4 environment variables in **Project Settings** → **Environment Variables**, with `NEXT_PUBLIC_APP_URL` set to your production URL (e.g. `https://your-app.vercel.app`).
