import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { STARTER_VIDEO_TEMPLATES } from '../constants';
import {
  VALIDATION,
  type ReportTargetType,
  type StorageProviderId,
  type UserPublic,
  type VideoComment,
  type VideoItem,
} from '../types';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function fetchForYouVideos(maxCount = 30): Promise<VideoItem[]> {
  try {
    const q = query(
      collection(db, 'videos'),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoItem);
  } catch (error) {
    // Fallback if composite index is still building: filter without orderBy
    try {
      const fallbackQ = query(
        collection(db, 'videos'),
        where('status', '==', 'active'),
        limit(maxCount)
      );
      const snap = await getDocs(fallbackQ);
      const items = snap.docs.map((d) => d.data() as VideoItem);
      return items.sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
    } catch {
      handleFirestoreError(error, OperationType.LIST, 'videos');
    }
  }
}

export async function fetchUserVideos(uid: string): Promise<VideoItem[]> {
  try {
    const q = query(
      collection(db, 'videos'),
      where('status', '==', 'active'),
      where('authorId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `videos?authorId=${uid}`);
  }
}

export async function fetchSavedVideos(uid: string): Promise<VideoItem[]> {
  try {
    const bookmarkSnap = await getDocs(
      query(collection(db, 'users_public', uid, 'bookmarks'), limit(40))
    );
    const videoIds = bookmarkSnap.docs.map((d) => d.id);
    if (videoIds.length === 0) return [];

    const videos: VideoItem[] = [];
    for (const vid of videoIds) {
      const vSnap = await getDoc(doc(db, 'videos', vid));
      if (vSnap.exists()) {
        const data = vSnap.data() as VideoItem;
        if (data.status === 'active') {
          videos.push(data);
        }
      }
    }
    return videos;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users_public/${uid}/bookmarks`);
  }
}

export async function fetchPublicProfile(uid: string): Promise<UserPublic | null> {
  try {
    const snap = await getDoc(doc(db, 'users_public', uid));
    return snap.exists() ? (snap.data() as UserPublic) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users_public/${uid}`);
  }
}

export async function searchVideosAndUsers(
  keyword: string
): Promise<{ videos: VideoItem[]; users: UserPublic[] }> {
  const term = keyword.trim().toLowerCase();
  try {
    const [videosSnap, usersSnap] = await Promise.all([
      getDocs(query(collection(db, 'videos'), where('status', '==', 'active'), limit(50))),
      getDocs(query(collection(db, 'users_public'), where('status', '==', 'active'), limit(50))),
    ]);

    const allVideos = videosSnap.docs.map((d) => d.data() as VideoItem);
    const allUsers = usersSnap.docs.map((d) => d.data() as UserPublic);

    if (!term) {
      return { videos: allVideos.slice(0, 20), users: allUsers.slice(0, 20) };
    }

    const matchedVideos = allVideos.filter(
      (v) =>
        v.title.toLowerCase().includes(term) ||
        v.description.toLowerCase().includes(term) ||
        v.authorUsername.toLowerCase().includes(term) ||
        v.authorDisplayName.toLowerCase().includes(term) ||
        v.hashtags.some((h) => h.toLowerCase().includes(term))
    );

    const matchedUsers = allUsers.filter(
      (u) =>
        u.username.toLowerCase().includes(term) ||
        u.displayName.toLowerCase().includes(term) ||
        u.bio.toLowerCase().includes(term)
    );

    return { videos: matchedVideos, users: matchedUsers };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'search');
  }
}

export async function createVideoPost(params: {
  videoId?: string;
  author: UserPublic;
  title: string;
  description: string;
  hashtags: string[];
  videoUrl: string;
  thumbnailUrl: string;
  storageProvider: StorageProviderId;
  durationSec: number;
}): Promise<VideoItem> {
  const id = params.videoId && VALIDATION.ID_PATTERN.test(params.videoId)
    ? params.videoId
    : generateId('vid');
  const title = params.title.trim().slice(0, VALIDATION.VIDEO_TITLE_MAX);
  if (title.length < VALIDATION.VIDEO_TITLE_MIN) {
    throw new Error('กรุณากรอกชื่อวิดีโอ');
  }
  const description = params.description.trim().slice(0, VALIDATION.VIDEO_DESC_MAX);
  const hashtags = params.hashtags
    .map((t) => t.replace(/^#/, '').trim().slice(0, VALIDATION.HASHTAG_ITEM_MAX))
    .filter(Boolean)
    .slice(0, VALIDATION.HASHTAGS_MAX);

  const videoPayload: VideoItem = {
    id,
    authorId: params.author.uid,
    authorUsername: params.author.username.slice(0, 40),
    authorDisplayName: params.author.displayName.slice(0, VALIDATION.DISPLAY_NAME_MAX),
    authorAvatarUrl: params.author.avatarUrl.slice(0, VALIDATION.AVATAR_URL_MAX),
    title,
    description,
    hashtags,
    videoUrl: params.videoUrl.slice(0, VALIDATION.VIDEO_URL_MAX),
    thumbnailUrl: params.thumbnailUrl.slice(0, VALIDATION.VIDEO_URL_MAX),
    storageProvider: params.storageProvider,
    durationSec: Math.max(1, Math.min(600, Math.round(params.durationSec))),
    likesCount: 0,
    commentsCount: 0,
    bookmarksCount: 0,
    viewsCount: 0,
    status: 'active',
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'videos', id), {
    ...videoPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users_public', params.author.uid), {
    videosCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return videoPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `videos/${id}`);
  }
}

export async function deleteOwnVideo(videoId: string, authorId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'videos', videoId));
  batch.update(doc(db, 'users_public', authorId), {
    videosCount: increment(-1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `videos/${videoId}`);
  }
}

export async function getLikeAndBookmarkState(
  videoId: string,
  uid: string
): Promise<{ liked: boolean; bookmarked: boolean }> {
  try {
    const [likeSnap, bmSnap] = await Promise.all([
      getDoc(doc(db, 'videos', videoId, 'likes', uid)),
      getDoc(doc(db, 'videos', videoId, 'bookmarks', uid)),
    ]);
    return { liked: likeSnap.exists(), bookmarked: bmSnap.exists() };
  } catch {
    return { liked: false, bookmarked: false };
  }
}

export async function toggleLikeVideo(
  videoId: string,
  uid: string,
  currentlyLiked: boolean
): Promise<boolean> {
  const batch = writeBatch(db);
  const likeRef = doc(db, 'videos', videoId, 'likes', uid);
  const videoRef = doc(db, 'videos', videoId);

  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(videoRef, {
      likesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(likeRef, {
      userId: uid,
      videoId,
      createdAt: serverTimestamp(),
    });
    batch.update(videoRef, {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return !currentlyLiked;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `videos/${videoId}/likes/${uid}`);
  }
}

export async function toggleBookmarkVideo(
  videoId: string,
  uid: string,
  currentlyBookmarked: boolean
): Promise<boolean> {
  const batch = writeBatch(db);
  const videoBmRef = doc(db, 'videos', videoId, 'bookmarks', uid);
  const userBmRef = doc(db, 'users_public', uid, 'bookmarks', videoId);
  const videoRef = doc(db, 'videos', videoId);

  if (currentlyBookmarked) {
    batch.delete(videoBmRef);
    batch.delete(userBmRef);
    batch.update(videoRef, {
      bookmarksCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(videoBmRef, {
      userId: uid,
      videoId,
      createdAt: serverTimestamp(),
    });
    batch.set(userBmRef, {
      userId: uid,
      videoId,
      createdAt: serverTimestamp(),
    });
    batch.update(videoRef, {
      bookmarksCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return !currentlyBookmarked;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `videos/${videoId}/bookmarks/${uid}`);
  }
}

export async function fetchComments(videoId: string): Promise<VideoComment[]> {
  try {
    const q = query(
      collection(db, 'videos', videoId, 'comments'),
      where('status', '==', 'active'),
      limit(50)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as VideoComment);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `videos/${videoId}/comments`);
  }
}

export async function addComment(
  videoId: string,
  author: UserPublic,
  rawText: string
): Promise<VideoComment> {
  const text = rawText.trim().slice(0, VALIDATION.COMMENT_MAX);
  if (text.length < VALIDATION.COMMENT_MIN) {
    throw new Error('กรุณาพิมพ์ความคิดเห็น');
  }

  const commentId = generateId('cmt');
  const commentData: VideoComment = {
    id: commentId,
    videoId,
    authorId: author.uid,
    authorUsername: author.username.slice(0, 40),
    authorAvatarUrl: author.avatarUrl.slice(0, VALIDATION.AVATAR_URL_MAX),
    text,
    status: 'active',
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'videos', videoId, 'comments', commentId), {
    ...commentData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'videos', videoId), {
    commentsCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return commentData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `videos/${videoId}/comments/${commentId}`);
  }
}

export async function deleteComment(videoId: string, commentId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'videos', videoId, 'comments', commentId));
  batch.update(doc(db, 'videos', videoId), {
    commentsCount: increment(-1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `videos/${videoId}/comments/${commentId}`);
  }
}

export async function checkIsFollowing(followerId: string, followingId: string): Promise<boolean> {
  if (!followerId || !followingId || followerId === followingId) return false;
  try {
    const snap = await getDoc(doc(db, 'follows', `${followerId}_${followingId}`));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function toggleFollowUser(
  followerId: string,
  followingId: string,
  currentlyFollowing: boolean
): Promise<boolean> {
  if (followerId === followingId) {
    throw new Error('ไม่สามารถติดตามตัวเองได้');
  }
  const followId = `${followerId}_${followingId}`;
  const batch = writeBatch(db);
  const followRef = doc(db, 'follows', followId);
  const followerRef = doc(db, 'users_public', followerId);
  const followingRef = doc(db, 'users_public', followingId);

  if (currentlyFollowing) {
    batch.delete(followRef);
    batch.update(followerRef, {
      followingCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    batch.update(followingRef, {
      followersCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(followRef, {
      followerId,
      followingId,
      createdAt: serverTimestamp(),
    });
    batch.update(followerRef, {
      followingCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(followingRef, {
      followersCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return !currentlyFollowing;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function incrementViewCount(videoId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      viewsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking view telemetry
  }
}

export async function submitReport(params: {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerId: string;
  reason: string;
  details: string;
}): Promise<void> {
  const reportId = generateId('rep');
  const payload = {
    id: reportId,
    reporterId: params.reporterId,
    targetType: params.targetType,
    targetId: params.targetId,
    targetOwnerId: params.targetOwnerId,
    reason: params.reason.trim().slice(0, VALIDATION.REPORT_REASON_MAX),
    details: params.details.trim().slice(0, VALIDATION.REPORT_DETAILS_MAX),
    status: 'pending',
    resolutionNote: '',
    resolvedBy: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await writeBatch(db)
      .set(doc(db, 'reports', reportId), payload)
      .commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

export async function seedStarterVideos(author: UserPublic): Promise<number> {
  const batch = writeBatch(db);
  for (let i = 0; i < STARTER_VIDEO_TEMPLATES.length; i++) {
    const tpl = STARTER_VIDEO_TEMPLATES[i];
    const vidId = generateId(`seed${i + 1}`);
    batch.set(doc(db, 'videos', vidId), {
      id: vidId,
      authorId: author.uid,
      authorUsername: author.username.slice(0, 40),
      authorDisplayName: author.displayName.slice(0, VALIDATION.DISPLAY_NAME_MAX),
      authorAvatarUrl: author.avatarUrl.slice(0, VALIDATION.AVATAR_URL_MAX),
      title: tpl.title.slice(0, VALIDATION.VIDEO_TITLE_MAX),
      description: tpl.description.slice(0, VALIDATION.VIDEO_DESC_MAX),
      hashtags: tpl.hashtags,
      videoUrl: tpl.videoUrl,
      thumbnailUrl: tpl.thumbnailUrl,
      storageProvider: tpl.storageProvider,
      durationSec: tpl.durationSec,
      likesCount: 0,
      commentsCount: 0,
      bookmarksCount: 0,
      viewsCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'users_public', author.uid), {
    videosCount: increment(STARTER_VIDEO_TEMPLATES.length),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return STARTER_VIDEO_TEMPLATES.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'videos/seed');
  }
}

export async function deleteSingleDocument(path: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, path, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${path}/${id}`);
  }
}
