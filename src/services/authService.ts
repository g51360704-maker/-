import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as firebaseUpdateAuthProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { BOOTSTRAP_ADMIN_EMAIL } from '../constants';
import {
  VALIDATION,
  type AuthSession,
  type UserPrivate,
  type UserPublic,
} from '../types';
import { auth, db, googleProvider } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

function sanitizeUsername(raw: string, uid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.]|[_.]$/g, '');
  const base = cleaned.length >= 3 ? cleaned : `user_${uid.slice(0, 6)}`;
  return base.slice(0, VALIDATION.USERNAME_MAX);
}

export async function signInWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  try {
    const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    return credential.user;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'โปรเจกต์ Firebase นี้เปิดใช้งานเฉพาะ Google Sign-In ในระบบเริ่มต้น กรุณาเข้าสู่ระบบด้วย Google หรือเปิด Email/Password ใน Firebase Console'
      );
    }
    throw error;
  }
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  try {
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await firebaseUpdateAuthProfile(credential.user, {
      displayName: displayName.trim().slice(0, VALIDATION.DISPLAY_NAME_MAX),
    });
    return credential.user;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'กรุณาสมัครและเข้าสู่ระบบด้วย Google Sign-In (ปุ่มสีแดงด้านล่าง) หรือเปิดใช้งาน Email/Password ใน Firebase Console -> Authentication'
      );
    }
    throw error;
  }
}

export async function logOut(): Promise<void> {
  await signOut(auth);
}

export async function fetchAuthSession(user: User | null): Promise<AuthSession> {
  if (!user) {
    return {
      authReady: true,
      uid: null,
      email: null,
      emailVerified: false,
      publicProfile: null,
      privateProfile: null,
      isAdmin: false,
      isSuspended: false,
      needsProfileSetup: false,
    };
  }

  const uid = user.uid;
  let publicProfile: UserPublic | null = null;
  let privateProfile: UserPrivate | null = null;
  let hasAdminDoc = false;

  try {
    const pubSnap = await getDoc(doc(db, 'users_public', uid));
    if (pubSnap.exists()) {
      publicProfile = pubSnap.data() as UserPublic;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users_public/${uid}`);
  }

  try {
    const privSnap = await getDoc(doc(db, 'users_private', uid));
    if (privSnap.exists()) {
      privateProfile = privSnap.data() as UserPrivate;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users_private/${uid}`);
  }

  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    hasAdminDoc = adminSnap.exists();
  } catch {
    hasAdminDoc = false;
  }

  const isBootstrapAdmin =
    Boolean(user.emailVerified) &&
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const isAdmin = Boolean(user.emailVerified) && (hasAdminDoc || isBootstrapAdmin);
  const isSuspended =
    privateProfile?.status === 'suspended' || publicProfile?.status === 'suspended';

  return {
    authReady: true,
    uid,
    email: user.email,
    emailVerified: user.emailVerified,
    publicProfile,
    privateProfile,
    isAdmin,
    isSuspended,
    needsProfileSetup: !publicProfile || !privateProfile,
  };
}

export async function createInitialUserProfile(
  user: User,
  input?: { username?: string; displayName?: string; bio?: string }
): Promise<void> {
  if (!user.emailVerified) {
    throw new Error('กรุณายืนยันอีเมลก่อนสร้างโปรไฟล์ (หรือเข้าสู่ระบบด้วย Google)');
  }
  const uid = user.uid;
  const email = (user.email || `${uid}@smartvideo.local`).slice(0, 120);
  const rawUsername = input?.username?.trim() || email.split('@')[0] || `user_${uid.slice(0, 6)}`;
  const username = sanitizeUsername(rawUsername, uid);
  const displayName = (input?.displayName?.trim() || user.displayName || username).slice(
    0,
    VALIDATION.DISPLAY_NAME_MAX
  );
  const bio = (input?.bio?.trim() || 'ครีเอเตอร์บน SMART VIDEO กูกูเก้า้กาโง่').slice(
    0,
    VALIDATION.BIO_MAX
  );
  const avatarUrl = (user.photoURL || '').slice(0, VALIDATION.AVATAR_URL_MAX);

  const batch = writeBatch(db);
  const pubRef = doc(db, 'users_public', uid);
  const privRef = doc(db, 'users_private', uid);

  batch.set(pubRef, {
    uid,
    username,
    displayName,
    bio,
    avatarUrl,
    followersCount: 0,
    followingCount: 0,
    videosCount: 0,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(privRef, {
    uid,
    email,
    role: 'user',
    status: 'active',
    suspendedReason: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users_public/${uid}`);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: { username: string; displayName: string; bio: string; avatarUrl: string }
): Promise<void> {
  const cleanUsername = updates.username.trim();
  if (
    cleanUsername.length < VALIDATION.USERNAME_MIN ||
    cleanUsername.length > VALIDATION.USERNAME_MAX ||
    !VALIDATION.USERNAME_PATTERN.test(cleanUsername)
  ) {
    throw new Error('Username ต้องมีความยาว 3-30 ตัวอักษร (a-z, 0-9, _ หรือ . เท่านั้น)');
  }
  const cleanDisplay = updates.displayName.trim().slice(0, VALIDATION.DISPLAY_NAME_MAX);
  if (cleanDisplay.length < VALIDATION.DISPLAY_NAME_MIN) {
    throw new Error('กรุณากรอกชื่อแสดงผล');
  }
  const cleanBio = updates.bio.trim().slice(0, VALIDATION.BIO_MAX);
  const cleanAvatar = updates.avatarUrl.trim().slice(0, VALIDATION.AVATAR_URL_MAX);

  try {
    await updateDoc(doc(db, 'users_public', uid), {
      username: cleanUsername,
      displayName: cleanDisplay,
      bio: cleanBio,
      avatarUrl: cleanAvatar,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users_public/${uid}`);
  }
}

export function subscribeToAuth(callback: (session: AuthSession) => void): () => void {
  return onAuthStateChanged(auth, async (user) => {
    try {
      const session = await fetchAuthSession(user);
      callback(session);
    } catch (error) {
      console.error('Failed to resolve auth session:', error);
      callback({
        authReady: true,
        uid: user?.uid ?? null,
        email: user?.email ?? null,
        emailVerified: Boolean(user?.emailVerified),
        publicProfile: null,
        privateProfile: null,
        isAdmin: false,
        isSuspended: false,
        needsProfileSetup: Boolean(user),
      });
    }
  });
}
