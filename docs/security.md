# Security Architecture & Threat Model

## 1. Threat Model & Mitigations

| Threat | Mitigation |
|---|---|
| **Broken Access Control / IDOR** | PostgreSQL Row Level Security (RLS) enabled on all 29 tables + `storage.objects`. Every RPC checks `auth.uid()`. |
| **Underage Registration (<18)** | Zod client validation + PostgreSQL `CHECK (date_of_birth <= CURRENT_DATE - INTERVAL '18 years')` + trigger making `date_of_birth` immutable by users. |
| **Fake Verification / Privilege Escalation** | Trigger `protect_profile_privileged_fields` blocks users from editing `is_verified`, `verification_level`, or `account_status`. `admin_roles` cannot be self-granted. |
| **Duplicate Matches (Race Condition)** | `perform_swipe` acquires `pg_advisory_xact_lock` on the canonical user pair and enforces `UNIQUE (user_a_id, user_b_id)`. |
| **GPS & EXIF Metadata Leaks** | Exact GPS never stored in public columns; `upload-media` Edge Function validates magic bytes and strips JPEG `APP1..APP15`/`COM` segments before storage. |
| **XSS / Script Injection in Chat** | Messages rendered as plain React text nodes (no `dangerouslySetInnerHTML`), max 2000 chars enforced in Zod + DB `CHECK`. |
| **Account Enumeration** | `ForgotPasswordPage` always shows a generic response regardless of whether the email exists. |
| **Secret Exposure** | Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are exposed to the browser; `SUPABASE_SERVICE_ROLE_KEY` lives strictly in Edge Function secrets. |

## 2. Security Tests
- `supabase/tests/rls_security_test.sql`: Verifies User A cannot update User B's profile, cannot insert matches directly, cannot escalate to `super_admin`, cannot call `admin_moderate_user`, and underage DOBs are rejected.
- `tests/unit/validation.test.ts`: Verifies Zod schema enforcement for 18+ age, password complexity, message length, and report details.
