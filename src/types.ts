export type UserRole = 'user' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type VideoStatus = 'active' | 'removed' | 'flagged';
export type ReportStatus = 'pending' | 'reviewed' | 'resolved' | 'dismissed';
export type ReportTargetType = 'video' | 'user' | 'comment';
export type StorageProviderId =
  | 'firebase_storage'
  | 'cloudinary_compatible'
  | 'custom_cdn'
  | 'local_cache';

export type AppTab = 'foryou' | 'search' | 'upload' | 'saved' | 'profile';

/**
 * Synchronized verbatim with firebase-blueprint.json & firestore.rules
 */
export const VALIDATION = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  USERNAME_PATTERN: /^[a-zA-Z0-9_.]+$/,
  USERNAME_MIN: 3,
  USERNAME_MAX: 30,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 50,
  BIO_MAX: 200,
  AVATAR_URL_MAX: 500,
  VIDEO_TITLE_MIN: 1,
  VIDEO_TITLE_MAX: 120,
  VIDEO_DESC_MAX: 500,
  VIDEO_URL_MAX: 1000,
  HASHTAGS_MAX: 10,
  HASHTAG_ITEM_MAX: 40,
  COMMENT_MIN: 1,
  COMMENT_MAX: 500,
  REPORT_REASON_MAX: 100,
  REPORT_DETAILS_MAX: 500,
  SUSPENDED_REASON_MAX: 300,
  RESOLUTION_NOTE_MAX: 300,
} as const;

export interface UserPublic {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  followersCount: number;
  followingCount: number;
  videosCount: number;
  status: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  suspendedReason: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  hashtags: string[];
  videoUrl: string;
  thumbnailUrl: string;
  storageProvider: StorageProviderId;
  durationSec: number;
  likesCount: number;
  commentsCount: number;
  bookmarksCount: number;
  viewsCount: number;
  status: VideoStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  authorId: string;
  authorUsername: string;
  authorAvatarUrl: string;
  text: string;
  status: 'active' | 'deleted';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerId: string;
  reason: string;
  details: string;
  status: ReportStatus;
  resolutionNote: string;
  resolvedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminUserRecord {
  publicProfile: UserPublic;
  privateProfile: UserPrivate | null;
  hasAdminDoc: boolean;
}

export interface AdminDashboardStats {
  totalUsers: number;
  totalVideos: number;
  activeVideos: number;
  pendingReports: number;
}

export interface AuthSession {
  authReady: boolean;
  uid: string | null;
  email: string | null;
  emailVerified: boolean;
  publicProfile: UserPublic | null;
  privateProfile: UserPrivate | null;
  isAdmin: boolean;
  isSuspended: boolean;
  needsProfileSetup: boolean;
}
