# API & RPC Documentation

## PostgreSQL RPCs (`supabase.rpc(...)`)

| RPC Name | Parameters | Description |
|---|---|---|
| `perform_swipe` | `p_swiped_id uuid, p_direction text` | Atomically records like/pass/super_like and creates match + conversation on mutual like. |
| `rewind_last_swipe` | None | Rewinds caller's most recent eligible swipe. |
| `get_discovery_profiles` | `p_limit int, p_mode text` | Returns filtered, privacy-respecting discovery or `top_picks` cards. |
| `get_incoming_likes` | None | Returns profiles that liked or super-liked the caller. |
| `activate_boost` | None | Activates a 30-minute visibility boost (1 per 60 minutes cooldown). |
| `block_user` | `p_blocked_id uuid, p_reason text` | Blocks a user and marks any active match as `blocked`. |
| `unmatch_user` | `p_match_id uuid` | Unmatches an active match. |
| `admin_moderate_user` | `p_target_user_id uuid, p_action_type text, p_reason text` | Admin-only moderation action with audit log. |
| `admin_review_verification` | `p_request_id uuid, p_decision text, p_rejection_reason text` | Admin-only selfie verification review. |

## Supabase Edge Functions

| Endpoint | Method | Auth | Description |
|---|---|---|---|
| `/functions/v1/upload-media` | `POST` (multipart) | Bearer JWT | Validates image magic bytes, strips EXIF/GPS metadata, uploads to private bucket. |
| `/functions/v1/get-signed-urls` | `POST` (JSON) | Bearer JWT | Authorizes access and returns 15-minute signed URLs. |
| `/functions/v1/delete-account` | `POST` (JSON) | Bearer JWT | Removes user storage objects and deletes `auth.users` record. |
