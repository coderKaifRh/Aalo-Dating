# Aalo — System Architecture

## 1. Overview
**Aalo** is a production-oriented, privacy-first dating web application initially targeting adults (18+) in Bangladesh with built-in multi-country, multi-currency, and timezone-aware internationalization. Every premium-style feature (unlimited likes, unlimited rewinds, see who likes you, Super Likes, Boost, Passport, Top Picks, Advanced Filters, Incognito Mode, Read Receipts, Photo Messaging, and WebRTC Video Calling) is available free to all verified adult users.

## 2. High-Level Architecture Diagram

```mermaid
flowchart TD
    Client["React + TypeScript + Vite SPA (Cloudflare Pages)"]
    Auth["Supabase Auth (JWT, Email Verification, OAuth, MFA)"]
    DB["PostgreSQL + PostGIS/Math Distance + RLS"]
    RT["Supabase Realtime (Postgres Changes, Presence, Broadcast)"]
    Edge["Supabase Edge Functions (Deno)"]
    Media["Cloudflare R2 / Supabase Storage (Private Buckets + Signed URLs)"]
    WebRTC["WebRTC Peer Connection (STUN / TURN)"]

    Client -->|"HTTPS + JWT"| Auth
    Client -->|"PostgREST / RPC (RLS Enforced)"| DB
    Client -->|"WebSocket (Authorized Channels)"| RT
    Client -->|"Privileged Ops (Media Validation, EXIF Strip, Deletion, Admin)"| Edge
    Edge -->|"Service Role (Server-Side Only)"| DB
    Edge -->|"Signed URLs & Stripped Variants"| Media
    Client <-->|"SDP/ICE via DB-Authorized Signaling"| RT
    Client <-->|"Encrypted P2P / Relayed Media"| WebRTC
```

## 3. Key Architectural Decisions

1. **Zero Client-Side Trust**:
   - All authorization is enforced in PostgreSQL via Row Level Security (RLS) and `SECURITY DEFINER` RPCs with explicit `auth.uid()` checks.
   - No `service_role` key is ever placed in `VITE_*` environment variables.
2. **Atomic Business Operations in PostgreSQL**:
   - Swiping (`perform_swipe`) and matching execute inside a single PostgreSQL transaction with row-level/advisory locking so concurrent mutual likes create exactly one match and one conversation.
   - Rewinding (`rewind_last_swipe`) verifies ownership and atomically reverts eligible swipes.
3. **Privacy-By-Design Location System**:
   - Exact GPS coordinates are never stored in public profile columns or returned to clients.
   - Coordinates are quantized/fuzzed (`lat_fuzzy`, `lng_fuzzy`) on the server, and Passport locations are stored separately in `discovery_locations`.
4. **Media Security & EXIF Stripping**:
   - Uploads go through a Supabase Edge Function (`upload-media`) that inspects magic bytes (rejecting non-images/executables), strips EXIF/GPS metadata, enforces size/count limits, and stores files in private buckets served via short-lived signed URLs.
5. **Internationalization & Bangladesh-First Launch**:
   - Configurable country/city catalog (`BD` default with Dhaka, Chattogram, Sylhet, Rajshahi, Khulna, Barishal, Rangpur, Mymensingh) plus international cities for Passport.
   - All timestamps stored in UTC (`timestamptz`) and formatted in the user's configured timezone.

## 4. Free-Tier Infrastructure & Scaling Roadmap

| Service | Free Tier Limits (Initial Target: 1,000 users / 100 DAU) | Scaling Trigger (~5,000–50,000 users) |
|---|---|---|
| **Cloudflare Pages** | Unlimited bandwidth, 500 builds/month | Remains free for static SPA; Workers if SSR/edge API added |
| **Supabase Auth & DB** | 50,000 MAU, 500 MB DB, 2 GB egress | Upgrade to Supabase Pro (\$25/mo) at >500 MB DB or >50k MAU; add read replicas if needed |
| **Supabase Realtime** | 200 concurrent connections, 2M messages/mo | Upgrade to Pro (500+ concurrent) & scope subscriptions to active conversation only |
| **Cloudflare R2** | 10 GB storage, 1M Class A, 10M Class B ops/mo, zero egress | \$0.015/GB/mo beyond 10 GB; zero egress keeps photo-heavy dating traffic affordable |
| **WebRTC TURN** | Free public STUN + Metered/Cloudflare Calls free tier | Dedicated TURN (Cloudflare Calls / Metered.ca) billed per GB relayed (~10–20% of calls) |
