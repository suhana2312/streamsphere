export type UserRole = 'viewer' | 'content_editor' | 'media_ops' | 'subscription_support' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface Category {
  id?: string;
  slug: string;
  name: string;
  description?: string;
}

export interface ContentTitle {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  content_type: string;
  release_year: number;
  duration_seconds: number;
  maturity_rating: string;
  language?: string;
  required_plan_code: 'free' | 'basic' | 'premium';
  status: string;
  featured: boolean;
  cast_members?: string[];
  tags?: string[];
  poster_url?: string | null;
  backdrop_url?: string | null;
  categories?: Category[];
  recommendationScore?: number;
  recommendationReason?: string;
  assets?: Array<{
    id: string;
    status: string;
    mime_type: string;
    width?: number;
    height?: number;
    renditions?: Array<{ profile: string; format: string; bitrate_kbps: number; status: string }>;
  }>;
  watchProgress?: WatchProgressItem | null;
}

export interface WatchProgressItem {
  content_id?: string;
  slug?: string;
  title?: string;
  poster_url?: string | null;
  position_seconds: number;
  duration_seconds: number;
  completed: boolean;
  completion_pct: number;
  updated_at?: string;
}

export interface PlaylistItem {
  content_id: string;
  slug: string;
  title: string;
  poster_url?: string | null;
  duration_seconds: number;
  required_plan_code: string;
  position: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  is_public: boolean;
  items: PlaylistItem[];
}

export interface SubscriptionPlan {
  id: string;
  code: 'free' | 'basic' | 'premium';
  name: string;
  description: string;
  monthly_price_cents: number;
  currency: string;
  max_concurrent_streams: number;
  max_resolution: string;
  tier_rank: number;
}

export interface PlaybackAuthResponse {
  sessionId: string;
  deviceId: string;
  contentId: string;
  title: string;
  maxResolution: string;
  playbackToken: string;
  streamUrl: string;
  sandboxMediaUrl: string;
  tokenExpiresAt: string;
  sessionExpiresAt: string;
  resumePositionSeconds: number;
}
