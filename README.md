# LaundryGO (Web Platform)

**LaundryGO** is the **Next.js web platform** for the LaundryGO laundry booking and shop operations ecosystem (distinct from any companion mobile client). It provides role-based web portals for platform superadmins, multi-branch laundry shop owners, and branch employees to manage shop onboarding, orders, services, QR codes, analytics, and customer reports.

## Live Demo

- **Production URL:** [https://laundrygo-web.vercel.app](https://laundrygo-web.vercel.app)

## Architecture & Roles

Routing and role enforcement are handled at the edge/request layer in [`proxy.ts`](./proxy.ts) using Supabase Auth (`supabase.auth.getUser()`) and role lookups against `user_roles` / `roles`, combined with server-side shop and branch authorization in [`lib/owner-auth.ts`](./lib/owner-auth.ts).

| Portal / Route | Role | Capabilities |
| :--- | :--- | :--- |
| `/admin` | `superadmin` | Review and approve/reject shop onboarding requests, manage shops, branches, owners, and platform users. |
| `/owner` | `owner` | Multi-branch analytics dashboard (Recharts) with CSV exports for summary reports, orders, and activity logs. |
| `/owner/manage` | `owner` | Manage branches and branch staff assignments. |
| `/owner/services` | `owner` | Configure laundry services, pricing, and detergent options. |
| `/owner/qr-codes` | `owner` | Generate branch/shop QR codes (`qrcode`). |
| `/owner/reports` | `owner` | View and reply to customer reports/issues. |
| `/owner/settings` | `owner` | Update shop profile, operating hours, contact info, and upload shop logos. |
| `/employee` | `employee` | Process branch-scoped laundry orders, update order statuses, view locations on an interactive map, and trigger customer push notifications. |
| `/request-account` | Public | Self-service shop owner onboarding form with interactive map pin placement. |
| `/login`, `/forgot-password`, `/reset-password` | Public | Supabase authentication and password recovery flows (`/` redirects to `/login`). |
| `/customer`, `/delivery` | `customer`, `delivery` | Web route placeholders (*coming soon*; customer booking and delivery workflows are primarily handled in the companion mobile app). |

### Key Integrations

- **Supabase (`@supabase/ssr`, `@supabase/supabase-js`)** — Authentication, PostgreSQL database with Row Level Security (RLS), and Supabase Storage (shop logo uploads).
- **Leaflet & OpenStreetMap (`leaflet`, `react-leaflet`)** — Interactive maps for shop/branch location selection during onboarding (`/request-account`) and employee order operations (`/employee`).
- **Expo Push Notifications** — Sends push notifications via `https://exp.host/--/api/v2/push/send` when employees update customer orders (`app/api/employee/orders/route.ts`).
- **Nodemailer** — Transactional emails via Gmail SMTP (`lib/nodemailer.ts`) for onboarding and account notifications.
- **UI & Tooling** — Next.js 16, React 19, TypeScript, Tailwind CSS v4, Radix UI, Lucide icons, Framer Motion, Recharts, and Sonner.

## Screenshots

No static screenshots are currently committed in `public/`. You can explore the live interface at [https://laundrygo-web.vercel.app](https://laundrygo-web.vercel.app), or drop captured screenshots into `public/screenshots/` and fill in the table below:

| View | Description | Preview |
| :--- | :--- | :--- |
| Login & Onboarding | Role-aware sign-in and map-assisted shop request form | *Add screenshot* |
| Superadmin Portal (`/admin`) | Shop requests, owners, branches, and user administration | *Add screenshot* |
| Owner Dashboard (`/owner`) | Multi-branch KPIs, charts, CSV export, and activity logs | *Add screenshot* |
| Employee Portal (`/employee`) | Live order queue, status updates, and map view | *Add screenshot* |

## Local Setup & Environment Variables

### Prerequisites

- Node.js 20+ and npm
- A Supabase project configured with the LaundryGO schema and storage buckets
- (Optional) A Gmail account with an App Password for Nodemailer emails

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure `.env.local`

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key

# Email (Nodemailer / Gmail app password)
EMAIL_USER=your-email@gmail.com
EMAIL_APP_PASSWORD=your-gmail-app-password
```

| Variable | Required | Description |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase publishable/anon key (all access is enforced via session-aware RLS, storage bucket policies, and narrow Postgres RPCs — no `SUPABASE_SERVICE_ROLE_KEY` is required). |
| `EMAIL_USER` | Optional | Gmail address used by Nodemailer (`lib/nodemailer.ts`) for transactional emails. |
| `EMAIL_APP_PASSWORD` | Optional | Gmail App Password for `EMAIL_USER`. |

### 3. Run & Verify

```bash
# Start local development server
npm run dev

# Run TypeScript type checks
npm run typecheck

# Run ESLint
npm run lint

# Create a production build
npm run build
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Security & Production Notes

- **Zero `service_role` Key at Runtime:** LaundryGO runs 100% on `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` with session-aware `supabaseServer()` clients, Supabase Row Level Security (RLS), shop-scoped `storage.objects` policies, and narrow `SECURITY DEFINER` Postgres RPCs for atomic operations. No `SUPABASE_SERVICE_ROLE_KEY` is used or required.
- **Authentication & Authorization:** `proxy.ts` verifies sessions via `supabase.auth.getUser()` and gates `/admin`, `/owner`, and `/employee` by role. API route handlers pair RLS with server-side shop/branch ownership checks (`lib/owner-auth.ts`) and magic-byte validation on image uploads.
- **Distributed Rate Limiting:** [`lib/rate-limit.ts`](./lib/rate-limit.ts) implements shared, multi-instance Postgres-backed rate limiting via the `public.check_rate_limit` RPC, with a per-instance in-memory fallback.
- **Account Recovery & Staff Revocation:** Password recovery uses self-service `resetPasswordForEmail` flows, and staff access revocation is enforced on a shop-scoped basis without elevating to a service-role client.

## License

This project is licensed under the [MIT License](./LICENSE).
