import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  VALIDATION,
  type AdminDashboardStats,
  type AdminUserRecord,
  type ReportItem,
  type ReportStatus,
  type UserPrivate,
  type UserPublic,
  type VideoItem,
  type VideoStatus,
} from '../types';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export async function fetchAdminDashboardStats(): Promise<AdminDashboardStats> {
  try {
    const [usersCountSnap, totalVideosSnap, activeVideosSnap, pendingReportsSnap] =
      await Promise.all([
        getCountFromServer(collection(db, 'users_public')),
        getCountFromServer(collection(db, 'videos')),
        getCountFromServer(query(collection(db, 'videos'), where('status', '==', 'active'))),
        getCountFromServer(query(collection(db, 'reports'), where('status', '==', 'pending'))),
      ]);

    return {
      totalUsers: usersCountSnap.data().count,
      totalVideos: totalVideosSnap.data().count,
      activeVideos: activeVideosSnap.data().count,
      pendingReports: pendingReportsSnap.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_stats');
  }
}

export async function fetchAllUsersAdmin(): Promise<AdminUserRecord[]> {
  try {
    const [pubSnap, privSnap, adminsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users_public'), limit(100))),
      getDocs(query(collection(db, 'users_private'), limit(100))),
      getDocs(query(collection(db, 'admins'), limit(50))),
    ]);

    const privMap = new Map<string, UserPrivate>();
    privSnap.docs.forEach((d) => privMap.set(d.id, d.data() as UserPrivate));

    const adminSet = new Set<string>(adminsSnap.docs.map((d) => d.id));

    return pubSnap.docs.map((d) => {
      const publicProfile = d.data() as UserPublic;
      return {
        publicProfile,
        privateProfile: privMap.get(d.id) ?? null,
        hasAdminDoc: adminSet.has(d.id),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users_private');
  }
}

export async function fetchAllVideosAdmin(): Promise<VideoItem[]> {
  try {
    const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoItem);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, 'videos'), limit(100)));
      return snap.docs.map((d) => d.data() as VideoItem);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'videos');
    }
  }
}

export async function fetchReportsAdmin(): Promise<ReportItem[]> {
  try {
    const q = query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReportItem);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, 'reports'), limit(100)));
      return snap.docs.map((d) => d.data() as ReportItem);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    }
  }
}

export async function adminSetVideoStatus(
  videoId: string,
  status: VideoStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `videos/${videoId}`);
  }
}

export async function adminDeleteVideo(videoId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'videos', videoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `videos/${videoId}`);
  }
}

export async function adminSuspendUser(
  targetUid: string,
  suspend: boolean,
  reason: string
): Promise<void> {
  const newStatus = suspend ? 'suspended' : 'active';
  const cleanReason = suspend
    ? reason.trim().slice(0, VALIDATION.SUSPENDED_REASON_MAX) || 'ละเมิดกฎชุมชน SMART VIDEO'
    : '';

  const batch = writeBatch(db);
  batch.update(doc(db, 'users_public', targetUid), {
    status: newStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users_private', targetUid), {
    status: newStatus,
    suspendedReason: cleanReason,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users_private/${targetUid}`);
  }
}

export async function adminToggleUserAdminRole(
  targetUid: string,
  targetEmail: string,
  makeAdmin: boolean,
  grantedByUid: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users_private', targetUid), {
    role: makeAdmin ? 'admin' : 'user',
    updatedAt: serverTimestamp(),
  });
  if (makeAdmin) {
    batch.set(doc(db, 'admins', targetUid), {
      uid: targetUid,
      email: targetEmail.slice(0, 120),
      grantedBy: grantedByUid,
      createdAt: serverTimestamp(),
    });
  } else {
    batch.delete(doc(db, 'admins', targetUid));
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${targetUid}`);
  }
}

export async function adminResolveReport(
  reportId: string,
  status: ReportStatus,
  resolutionNote: string,
  adminUid: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      resolutionNote: resolutionNote.trim().slice(0, VALIDATION.RESOLUTION_NOTE_MAX),
      resolvedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}
