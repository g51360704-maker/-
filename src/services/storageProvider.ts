import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from './firebase';
import type { StorageProviderId } from '../types';

export interface VideoUploadInput {
  file: File;
  uid: string;
  videoId: string;
  onProgress?: (percent: number) => void;
}

export interface VideoUploadResult {
  videoUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  providerId: StorageProviderId;
}

export interface IVideoStorageProvider {
  readonly id: StorageProviderId;
  readonly label: string;
  readonly description: string;
  upload(input: VideoUploadInput): Promise<VideoUploadResult>;
}

const IDB_NAME = 'smart_video_local_blobs';
const IDB_STORE = 'videos';
const objectUrlCache = new Map<string, string>();

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveBlobToIdb(key: string, blob: Blob): Promise<void> {
  const db = await openBlobDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getBlobFromIdb(key: string): Promise<Blob | null> {
  const db = await openBlobDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function resolvePlayableVideoUrl(videoUrl: string): Promise<string> {
  if (!videoUrl.startsWith('idb://')) {
    return videoUrl;
  }
  const cached = objectUrlCache.get(videoUrl);
  if (cached) return cached;

  const key = videoUrl.slice('idb://'.length);
  const blob = await getBlobFromIdb(key);
  if (!blob) {
    throw new Error('ไม่พบไฟล์วิดีโอในหน่วยความจำเครื่องนี้');
  }
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(videoUrl, url);
  return url;
}

export async function extractVideoMetadata(
  file: File
): Promise<{ durationSec: number; thumbnailDataUrl: string }> {
  return new Promise((resolve) => {
    const tempUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = tempUrl;

    const cleanup = () => {
      URL.revokeObjectURL(tempUrl);
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration)
        ? Math.min(Math.max(Math.round(video.duration), 1), 600)
        : 15;
      video.currentTime = Math.min(0.5, duration / 2);
      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 270;
          canvas.height = 480;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#070709';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            const scale = Math.min(
              canvas.width / (video.videoWidth || 270),
              canvas.height / (video.videoHeight || 480)
            );
            const w = (video.videoWidth || 270) * scale;
            const h = (video.videoHeight || 480) * scale;
            ctx.drawImage(
              video,
              (canvas.width - w) / 2,
              (canvas.height - h) / 2,
              w,
              h
            );
          }
          cleanup();
          resolve({ durationSec: duration, thumbnailDataUrl: '' });
        } catch {
          cleanup();
          resolve({ durationSec: duration, thumbnailDataUrl: '' });
        }
      };
    };

    video.onerror = () => {
      cleanup();
      resolve({ durationSec: 15, thumbnailDataUrl: '' });
    };
  });
}

class FirebaseStorageProvider implements IVideoStorageProvider {
  readonly id: StorageProviderId = 'firebase_storage';
  readonly label = 'Firebase Storage (Cloud)';
  readonly description = 'อัปโหลดไฟล์ขึ้น Firebase Storage พร้อม fallback อัตโนมัติหาก Bucket ยังไม่เปิดใช้งาน';

  async upload(input: VideoUploadInput): Promise<VideoUploadResult> {
    const meta = await extractVideoMetadata(input.file);
    const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(storage, `videos/${input.uid}/${input.videoId}_${safeName}`);

    try {
      const url = await new Promise<string>((resolve, reject) => {
        const task = uploadBytesResumable(storageRef, input.file, {
          contentType: input.file.type || 'video/mp4',
        });
        const timeout = window.setTimeout(() => {
          task.cancel();
          reject(new Error('Firebase Storage timeout'));
        }, 18000);

        task.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
              input.onProgress?.(pct);
            }
          },
          (err) => {
            window.clearTimeout(timeout);
            reject(err);
          },
          async () => {
            window.clearTimeout(timeout);
            try {
              const downloadUrl = await getDownloadURL(task.snapshot.ref);
              resolve(downloadUrl);
            } catch (err) {
              reject(err);
            }
          }
        );
      });

      return {
        videoUrl: url,
        thumbnailUrl: '',
        durationSec: meta.durationSec,
        providerId: 'firebase_storage',
      };
    } catch (err) {
      console.warn('Firebase Storage unavailable or CORS-blocked, switching to Local Hybrid Storage:', err);
      return localHybridStorageProvider.upload(input);
    }
  }
}

class LocalHybridStorageProvider implements IVideoStorageProvider {
  readonly id: StorageProviderId = 'local_cache';
  readonly label = 'Local Device Vault (Instant)';
  readonly description = 'จัดเก็บไฟล์วิดีโอในเครื่องผ่าน IndexedDB เล่นได้ทันทีไม่ต้องรอ Cloud CORS';

  async upload(input: VideoUploadInput): Promise<VideoUploadResult> {
    input.onProgress?.(20);
    const meta = await extractVideoMetadata(input.file);
    input.onProgress?.(60);
    await saveBlobToIdb(input.videoId, input.file);
    input.onProgress?.(100);
    return {
      videoUrl: `idb://${input.videoId}`,
      thumbnailUrl: '',
      durationSec: meta.durationSec,
      providerId: 'local_cache',
    };
  }
}

class CustomCdnStorageProvider implements IVideoStorageProvider {
  readonly id: StorageProviderId = 'custom_cdn';
  readonly label = 'Custom CDN / External URL';
  readonly description = 'เชื่อมต่อผู้ให้บริการวิดีโอภายนอก (S3 / R2 / Cloudinary / MP4 URL)';
  private endpointUrl = '';

  setEndpoint(url: string) {
    this.endpointUrl = url.trim();
  }

  getEndpoint(): string {
    return this.endpointUrl;
  }

  async upload(input: VideoUploadInput): Promise<VideoUploadResult> {
    const meta = await extractVideoMetadata(input.file);
    if (this.endpointUrl) {
      const formData = new FormData();
      formData.append('file', input.file);
      const res = await fetch(this.endpointUrl, { method: 'POST', body: formData });
      if (!res.ok) {
        throw new Error(`CDN upload failed (${res.status})`);
      }
      const data = (await res.json()) as { url?: string; secure_url?: string };
      const uploadedUrl = data.secure_url || data.url;
      if (!uploadedUrl) {
        throw new Error('CDN response did not include a video URL');
      }
      input.onProgress?.(100);
      return {
        videoUrl: uploadedUrl,
        thumbnailUrl: '',
        durationSec: meta.durationSec,
        providerId: 'custom_cdn',
      };
    }
    throw new Error('กรุณาระบุ Upload Endpoint ของ Custom CDN หรือกรอกลิงก์ MP4 โดยตรง');
  }
}

export const firebaseStorageProvider = new FirebaseStorageProvider();
export const localHybridStorageProvider: IVideoStorageProvider = new LocalHybridStorageProvider();
export const customCdnStorageProvider = new CustomCdnStorageProvider();

export class StorageProviderManager {
  private providers = new Map<StorageProviderId, IVideoStorageProvider>([
    ['firebase_storage', firebaseStorageProvider],
    ['local_cache', localHybridStorageProvider],
    ['custom_cdn', customCdnStorageProvider],
  ]);

  getProvider(id: StorageProviderId): IVideoStorageProvider {
    return this.providers.get(id) ?? firebaseStorageProvider;
  }

  listProviders(): IVideoStorageProvider[] {
    return Array.from(this.providers.values());
  }
}

export const storageProviderManager = new StorageProviderManager();
