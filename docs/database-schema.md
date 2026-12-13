# Database Schema & Entity Relationships

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1"
    PROFILES ||--|| USER_PREFERENCES : "1:1"
    PROFILES ||--|| USER_PRIVACY_SETTINGS : "1:1"
    PROFILES ||--|| PROFILE_VERIFICATIONS : "1:1"
    PROFILES ||--|| DISCOVERY_LOCATIONS : "1:1"
    PROFILES ||--o{ USER_PHOTOS : "1:N"
    PROFILES ||--o{ USER_INTERESTS : "1:N"
    INTERESTS ||--o{ USER_INTERESTS : "1:N"
    PROFILES ||--o{ SWIPES : "swiper"
    PROFILES ||--o{ MATCHES : "user_a / user_b"
    MATCHES ||--|| CONVERSATIONS : "1:1"
    CONVERSATIONS ||--o{ CONVERSATION_PARTICIPANTS : "1:N"
    CONVERSATIONS ||--o{ MESSAGES : "1:N"
    MESSAGES ||--o{ MESSAGE_ATTACHMENTS : "1:N"
    MESSAGES ||--o{ MESSAGE_READS : "1:N"
    PROFILES ||--o{ NOTIFICATIONS : "1:N"
    PROFILES ||--o{ BLOCKS : "blocker / blocked"
    PROFILES ||--o{ REPORTS : "reporter / reported"
    PROFILES ||--o{ VERIFICATION_REQUESTS : "1:N"
    PROFILES ||--o{ BOOSTS : "1:N"
    PROFILES ||--o{ SUPER_LIKES : "1:N"
    PROFILES ||--o{ ADMIN_ROLES : "0..1"
    PROFILES ||--o{ MODERATION_ACTIONS : "1:N"
    PROFILES ||--o{ AUDIT_LOGS : "1:N"
```

## 2. Core Tables Summary

1. `profiles`: Core user identity, immutable `date_of_birth` (18+ enforced), `gender`, `interested_in`, `bio`, `occupation`, `education`, `languages`, `relationship_intention`, `height_cm`, `country_code`, `city`, `timezone`, `account_status`, `last_active_at`.
2. `user_preferences`: Discovery filters (`min_age`, `max_age`, `max_distance_km`, `interested_in`, `preferred_intentions`, `preferred_languages`, `preferred_education`, `only_recently_active`).
3. `user_photos`: Ordered photo references, variants JSON, `is_primary`, `moderation_status`.
4. `interests` & `user_interests`: Normalized interest tags.
5. `swipes`: `swiper_id`, `swiped_id`, `direction` (`like`, `pass`, `super_like`), `is_rewound`.
6. `matches`: Canonical ordered pair (`user_a_id < user_b_id`), `status` (`active`, `unmatched`, `blocked`).
7. `conversations`, `conversation_participants`, `messages`, `message_attachments`, `message_reads`: Real-time 1:1 messaging with read receipts and private attachments.
8. `notifications`: Server-generated notifications with read state.
9. `blocks` & `reports`: Safety controls and moderation queue.
10. `profile_verifications` & `verification_requests`: Email, phone, and selfie verification with retention expiry.
11. `boosts`, `super_likes`, `discovery_locations`, `user_privacy_settings`: Free premium-style feature state.
12. `user_devices`, `user_sessions`, `account_deletion_requests`: Session/device hygiene and GDPR-style account deletion.
13. `admin_roles`, `moderation_actions`, `audit_logs`: Least-privilege administration and immutable audit trail.
14. `call_signals`: WebRTC SDP/ICE signaling restricted to matched participants.
