export type Gender = 'woman' | 'man' | 'non_binary' | 'other';
export type RelationshipIntention =
  | 'long_term'
  | 'short_term'
  | 'new_friends'
  | 'figuring_out'
  | 'marriage';
export type AccountStatus = 'active' | 'suspended' | 'banned' | 'restricted_underage' | 'deleted';
export type SwipeDirection = 'like' | 'pass' | 'super_like';
export type MatchStatus = 'active' | 'unmatched' | 'blocked';
export type AdminRole = 'moderator' | 'admin' | 'super_admin';

export interface UserPhoto {
  id: string;
  user_id: string;
  storage_path: string;
  signed_url?: string;
  position: number;
  is_primary: boolean;
  moderation_status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface Interest {
  id: string;
  slug: string;
  label: string;
  category: string;
}

export interface ProfilePrompt {
  question: string;
  answer: string;
}

export interface Profile {
  id: string;
  display_name: string;
  date_of_birth: string;
  age?: number;
  gender: Gender;
  interested_in: Gender[];
  bio: string;
  occupation: string | null;
  education: string | null;
  languages: string[];
  hobbies?: string[];
  prompts?: ProfilePrompt[];
  relationship_intention: RelationshipIntention;
  height_cm: number | null;
  country_code: string;
  city: string;
  timezone: string;
  lat_fuzzy: number | null;
  lng_fuzzy: number | null;
  is_verified: boolean;
  verification_level: 'none' | 'email' | 'phone' | 'selfie';
  account_status: AccountStatus;
  last_active_at: string;
  created_at: string;
  updated_at: string;
}

export interface DiscoveryProfileCard {
  id: string;
  display_name: string;
  age: number | null;
  gender: Gender;
  bio: string;
  occupation: string | null;
  education: string | null;
  languages: string[];
  relationship_intention: RelationshipIntention;
  height_cm: number | null;
  city: string;
  country_code: string;
  distance_km: number | null;
  is_verified: boolean;
  verification_level: 'none' | 'email' | 'phone' | 'selfie';
  is_boosted: boolean;
  is_online: boolean;
  last_active_at: string | null;
  compatibility_score: number;
  shared_interests: string[];
  interests: string[];
  hobbies?: string[];
  prompts?: ProfilePrompt[];
  photos: Array<{
    id: string;
    storage_path: string;
    position: number;
    is_primary: boolean;
  }>;
  liked_me?: boolean;
  super_liked_me?: boolean;
  is_new_profile?: boolean;
}

export interface UserPreferences {
  user_id: string;
  min_age: number;
  max_age: number;
  max_distance_km: number;
  interested_in: Gender[];
  preferred_intentions: RelationshipIntention[];
  preferred_languages: string[];
  preferred_education: string[];
  only_recently_active: boolean;
  updated_at: string;
}

export interface UserPrivacySettings {
  user_id: string;
  incognito_mode: boolean;
  hide_age: boolean;
  hide_distance: boolean;
  show_online_status: boolean;
  read_receipts_enabled: boolean;
  notify_likes: boolean;
  notify_matches: boolean;
  notify_messages: boolean;
  updated_at: string;
}

export interface DiscoveryLocation {
  user_id: string;
  mode: 'actual' | 'passport';
  city: string;
  country_code: string;
  lat_fuzzy: number;
  lng_fuzzy: number;
  updated_at: string;
}

export interface MatchRecord {
  id: string;
  user_a_id: string;
  user_b_id: string;
  status: MatchStatus;
  matched_at: string;
  conversation_id: string;
  other_user: {
    id: string;
    display_name: string;
    age: number | null;
    city: string;
    is_verified: boolean;
    primary_photo_path: string | null;
    is_online: boolean;
  };
  last_message?: {
    content: string;
    created_at: string;
    sender_id: string;
    message_type: 'text' | 'image' | 'system';
  } | null;
  unread_count: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: 'text' | 'image' | 'system';
  created_at: string;
  attachments?: Array<{
    id: string;
    storage_path: string;
    mime_type: string;
  }>;
  read_by_other?: boolean;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: 'like' | 'super_like' | 'match' | 'message' | 'call' | 'verification' | 'moderation' | 'security';
  actor_id: string | null;
  reference_id: string | null;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}
