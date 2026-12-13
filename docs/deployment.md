# Deployment & Operations Guide

## 1. Prerequisites
- **Supabase** account (Free tier: 50,000 MAU, 500 MB DB, 2 GB egress)
- **Cloudflare** account (Cloudflare Pages free tier + optional R2 10 GB free)
- **TURN Provider** (optional for symmetric NATs; e.g., Cloudflare Calls or Metered.ca free tier)

## 2. Backend Setup (Supabase)
1. Create a new Supabase project in the closest region (e.g., Singapore `ap-southeast-1` for Bangladesh latency).
2. Run all migrations in `supabase/migrations/` (`0001` through `0004`) via `supabase db push` or the SQL Editor.
3. Run `supabase/seed.sql` to populate the `interests` catalog.
4. Deploy Edge Functions:
   ```bash
   supabase functions deploy upload-media
   supabase functions deploy get-signed-urls
   supabase functions deploy delete-account
   ```
5. Configure Auth Redirect Allowlists in Supabase Dashboard -> Authentication -> URL Configuration:
   - Site URL: `https://your-domain.pages.dev`
   - Redirect URLs: `https://your-domain.pages.dev/**`, `http://localhost:5173/**`

## 3. Frontend Setup (Cloudflare Pages)
1. Connect your repository to Cloudflare Pages.
2. Build command: `npm run build`
3. Build output directory: `dist`
4. Set environment variables in Cloudflare Pages (never commit `.env`):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_APP_URL`
   - `VITE_DEFAULT_COUNTRY=BD`
   - `VITE_DEFAULT_CURRENCY=BDT`
   - `VITE_DEFAULT_TIMEZONE=Asia/Dhaka`
5. Security headers in `public/_headers` are automatically applied by Cloudflare Pages.

## 4. Troubleshooting
- **Blank profiles / 401**: Ensure email verification is completed (`email_confirmed_at` is set) and RLS policies are applied.
- **Photos not loading**: Verify `upload-media` and `get-signed-urls` Edge Functions are deployed and `profile-photos` bucket exists.
- **WebRTC call fails on mobile/corporate Wi-Fi**: Configure `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL`.
