-- ============================================================================
-- Safely remove ONLY automated test accounts (@example.com)
-- Your real profiles (e.g., Kaif Rahman, Noshin Tasfia, friends) are untouched.
-- ============================================================================

-- 1. Preview test accounts that will be removed:
SELECT u.id, u.email, p.display_name
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE u.email LIKE '%@example.com';

-- 2. Delete ONLY those @example.com test accounts (cascades to profiles/swipes/matches/messages):
DELETE FROM auth.users
WHERE email LIKE '%@example.com';
