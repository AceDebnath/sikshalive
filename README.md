# ShikshaLive — EdTech Live-Batch & Course Platform

A production-ready, mobile-first Indian EdTech course and live-batch selling web application built with **React (Vite)**, **Tailwind CSS**, **React Router v6**, and **Supabase** (Auth, PostgreSQL, and Row Level Security). Engineered to serve **5,000+ students** on **Cloudflare Pages + Supabase Free Tier** with **0% payment gateway fees**.

---

## 1. Folder Structure

```text
edtech-live-platform/
├── index.html
├── package.json
├── postcss.config.js
├── tailwind.config.js
├── vite.config.js
├── .env.example
├── README.md
├── public/
│   └── _redirects                              # Cloudflare Pages SPA routing rule
├── supabase/
│   ├── schema.sql                              # Complete tables, triggers, indexes & RLS
│   └── functions/
│       └── create-upi-order/
│           └── index.ts                        # Optional UPI Gateway Edge Function template
└── src/
    ├── main.jsx
    ├── App.jsx                                 # React Router v6 routes + providers
    ├── index.css                               # Tailwind + custom scrollbar/watermark helpers
    ├── lib/
    │   └── supabase.js                         # Supabase client & config helpers
    ├── context/
    │   ├── AuthContext.jsx                     # Auth + Single-Device Session Lock
    │   └── ToastContext.jsx                    # Global toast notification system
    ├── components/
    │   ├── Navbar.jsx                          # Mobile-responsive top bar
    │   ├── ProtectedRoute.jsx                  # Auth + Admin + Session Lock guard
    │   ├── WatermarkedPlayer.jsx               # Anti-piracy YouTube Live player + dynamic watermark
    │   └── UpiQrCheckout.jsx                   # Dynamic UPI QR + UTR form + optional Gateway hook
    └── pages/
        ├── HomePage.jsx                        # / — Hero, trust metrics & batch catalog
        ├── BatchDetailPage.jsx                 # /batch/:slug — Syllabus accordion + sticky mobile bar
        ├── LoginPage.jsx                       # /login — Login & Sign Up toggle
        ├── CheckoutPage.jsx                    # /checkout/:batchId — 0% fee UPI checkout wrapper
        ├── DashboardPage.jsx                   # /dashboard — Enrolled & pending batches
        ├── ClassroomPage.jsx                   # /classroom/:batchId — Live player + updates + PDFs
        └── AdminPage.jsx                       # /admin — Payment queue & Batch/Live manager
```

---

## 2. Architecture Notes for 5,000+ Students on Free Tiers

1. **Zero Realtime Websocket Bottlenecks**: Supabase Free Tier caps concurrent Realtime connections at 200. Instead of holding open websockets for 5,000 students, the Single-Device Session Lock validates `profiles.active_session_id` via a lightweight indexed `SELECT` on route navigation, tab focus, and a jittered 3-minute interval inside the live classroom.
2. **Database-Enforced Security (RLS)**: `batch_secrets` (`youtube_live_id`) and `announcements_and_notes` are strictly blocked at the PostgreSQL layer via Row Level Security unless `profiles.role = 'admin'` or an `'approved'` row exists in `enrollments`.
3. **Cloudflare Pages Unlimited Bandwidth**: Static React/Vite assets are served from Cloudflare's global edge CDN with zero bandwidth charges, while live video streaming bandwidth is offloaded to unlisted YouTube Live embeds (`youtube-nocookie.com`).

---

## 3. Step-by-Step Setup & Cloudflare Pages Deployment

### Step 1: Configure Supabase
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**, paste the full contents of `supabase/schema.sql`, and click **Run**.
3. Go to **Authentication → Providers → Email**:
   - Ensure Email provider is enabled.
   - *(Recommended for faster Indian student onboarding)* Toggle **Confirm email** OFF if you want students to log in and pay immediately after sign-up.
4. Go to **Project Settings → API** and copy your **Project URL** and **`anon` public key**.

### Step 2: Run Locally
```bash
npm install
cp .env.example .env
# Fill VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_MERCHANT_UPI_ID, VITE_ACADEMY_NAME in .env
npm run dev
```

### Step 3: Create Your First Admin Account
1. Visit `/login` in your running app and sign up with your founder email.
2. In the **Supabase SQL Editor**, run:
   ```sql
   UPDATE public.profiles
   SET role = 'admin'
   WHERE email = 'your-founder-email@example.com';
   ```
3. Refresh the app — the **Admin Panel** link (`/admin`) will appear in the navigation bar.

### Step 4: Deploy to Cloudflare Pages (Free Tier)
1. Push this repository to **GitHub** or **GitLab**.
2. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Connect to Git**.
3. Select your repository and configure the build settings:
   - **Framework preset**: `Vite` (or `None`)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Node.js version**: Add environment variable `NODE_VERSION` = `18` (or `20`)
4. Under **Environment Variables (Production & Preview)**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_MERCHANT_UPI_ID`
   - `VITE_ACADEMY_NAME`
   - `VITE_USE_UPI_GATEWAY` (`false` for 0% fee manual UTR verification)
5. Click **Save and Deploy**.
6. `public/_redirects` is automatically copied into `dist/_redirects`, ensuring direct visits to `/batch/:slug`, `/classroom/:batchId`, and `/admin` resolve cleanly without 404 errors.
7. In **Supabase → Authentication → URL Configuration**, set **Site URL** to your Cloudflare Pages URL (e.g. `https://your-academy.pages.dev`) and add it to **Redirect URLs**.

### Step 5: Optional Automated UPI Gateway Webhook (Later Upgrade)
When you want automated UTR confirmation via a UPI Gateway:
1. Deploy `supabase/functions/create-upi-order/index.ts` with `supabase functions deploy create-upi-order`.
2. Set `UPI_GATEWAY_API_KEY` and `UPI_GATEWAY_BASE_URL` in Supabase Edge Function secrets.
3. Set `VITE_USE_UPI_GATEWAY=true` in Cloudflare Pages environment variables and redeploy.
