# Environment Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project settings.
3. Install dependencies and start the dev server:
   ```bash
   npm install
   npm run dev
   ```

## Environment Variables Reference

| Variable | Scope | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | Public (Browser) | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public (Browser) | Supabase anonymous key (safe with RLS) |
| `VITE_APP_URL` | Public (Browser) | Base URL for auth redirects |
| `VITE_TURN_URL` | Public (Browser) | Optional WebRTC TURN server URL |
| `VITE_TURN_USERNAME` | Public (Browser) | Optional TURN username |
| `VITE_TURN_CREDENTIAL` | Public (Browser) | Optional TURN credential |
| `VITE_DEFAULT_COUNTRY` | Public (Browser) | Default country code (`BD`) |
| `VITE_DEFAULT_CURRENCY` | Public (Browser) | Default currency code (`BDT`) |
| `VITE_DEFAULT_TIMEZONE` | Public (Browser) | Default timezone (`Asia/Dhaka`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret (Edge Only)** | Never prefix with `VITE_` |
