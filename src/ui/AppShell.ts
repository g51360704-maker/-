import {
  APP_NAME,
  BRAND_LOGO_TEXT,
  STARTER_VIDEO_TEMPLATES,
} from '../constants';
import { logOut, subscribeToAuth } from '../services/authService';
import { firebaseConnectionWarning } from '../services/firebase';
import {
  customCdnStorageProvider,
  resolvePlayableVideoUrl,
  storageProviderManager,
} from '../services/storageProvider';
import {
  checkIsFollowing,
  createVideoPost,
  deleteOwnVideo,
  fetchForYouVideos,
  fetchSavedVideos,
  fetchUserVideos,
  getLikeAndBookmarkState,
  incrementViewCount,
  searchVideosAndUsers,
  seedStarterVideos,
  toggleBookmarkVideo,
  toggleFollowUser,
  toggleLikeVideo,
} from '../services/videoService';
import {
  VALIDATION,
  type AppTab,
  type AuthSession,
  type StorageProviderId,
  type UserPublic,
  type VideoItem,
} from '../types';
import type { SmartVideoScene } from '../xr/SmartVideoScene';
import { AdminConsoleModal } from './adminView';
import { escapeHtml, ICONS } from './icons';
import { ModalManager, showToast } from './modals';

function buildShowcaseFallbackVideos(): VideoItem[] {
  return STARTER_VIDEO_TEMPLATES.map((tpl, i) => ({
    ...tpl,
    id: `showcase_${i + 1}`,
    authorId: 'showcase_creator',
    authorUsername: 'smartvideo_official',
    authorDisplayName: 'SMART VIDEO Official',
    authorAvatarUrl: '',
    likesCount: 120 + i * 37,
    commentsCount: 8 + i * 3,
    bookmarksCount: 24 + i * 9,
    viewsCount: 1400 + i * 520,
    status: 'active',
  }));
}

export class AppShell {
  private rootEl: HTMLElement;
  private modalManager = new ModalManager();
  private adminModal: AdminConsoleModal;
  private xrScene: SmartVideoScene | null = null;

  private session: AuthSession = {
    authReady: false,
    uid: null,
    email: null,
    emailVerified: false,
    publicProfile: null,
    privateProfile: null,
    isAdmin: false,
    isSuspended: false,
    needsProfileSetup: false,
  };

  private activeTab: AppTab = 'foryou';
  private videos: VideoItem[] = [];
  private isShowcaseMode = false;
  private activeVideoIndex = 0;
  private isMuted = false;
  private feedLoading = true;
  private feedError: string | null = null;

  private likedSet = new Set<string>();
  private bookmarkedSet = new Set<string>();
  private followingMap = new Map<string, boolean>();
  private viewedSet = new Set<string>();

  private savedVideos: VideoItem[] = [];
  private myVideos: VideoItem[] = [];
  private searchQuery = '';
  private searchResults: { videos: VideoItem[]; users: UserPublic[] } = {
    videos: [],
    users: [],
  };
  private searchLoading = false;

  private selectedUploadFile: File | null = null;
  private uploadPreviewObjectUrl: string | null = null;
  private selectedProvider: StorageProviderId = 'firebase_storage';

  private feedObserver: IntersectionObserver | null = null;
  private authUnsubscribe: (() => void) | null = null;
  private onboardingShownForUid: string | null = null;

  constructor() {
    this.rootEl = document.createElement('div');
    this.rootEl.id = 'sv-app-shell';
    document.body.appendChild(this.rootEl);

    this.adminModal = new AdminConsoleModal(() => {
      void this.refreshFeed();
      void this.refreshProfileAndSaved();
    });

    this.renderShellLayout();
    this.bindGlobalKeyboard();
    this.startAuthListener();
    void this.refreshFeed();
  }

  attachXRScene(scene: SmartVideoScene): void {
    this.xrScene = scene;
    this.syncXRScene();
  }

  getCurrentVideoId(): string | null {
    return this.videos[this.activeVideoIndex]?.id ?? null;
  }

  setXRActive(active: boolean): void {
    this.rootEl.classList.toggle('sv-xr-active', active);
    if (active) {
      this.pauseAllFeedVideos();
    }
    this.syncXRScene(active);
  }

  private renderShellLayout(): void {
    this.rootEl.innerHTML = `
      <header class="sv-topbar" id="sv-topbar"></header>
      <main class="sv-main">
        <section class="sv-tab-panel active" id="sv-panel-foryou"></section>
        <section class="sv-tab-panel" id="sv-panel-search"></section>
        <section class="sv-tab-panel" id="sv-panel-upload"></section>
        <section class="sv-tab-panel" id="sv-panel-saved"></section>
        <section class="sv-tab-panel" id="sv-panel-profile"></section>
      </main>
      <nav class="sv-bottom-nav" aria-label="เมนูหลัก">
        <button type="button" class="sv-nav-btn active" data-tab="foryou">
          ${ICONS.home}
          <span>หน้าแรก</span>
        </button>
        <button type="button" class="sv-nav-btn" data-tab="search">
          ${ICONS.search}
          <span>ค้นหา</span>
        </button>
        <button type="button" class="sv-nav-btn" data-tab="upload" aria-label="อัปโหลดวิดีโอ">
          <span class="sv-nav-upload-pill">${ICONS.plus}</span>
          <span>อัปโหลด</span>
        </button>
        <button type="button" class="sv-nav-btn" data-tab="saved">
          ${ICONS.bookmark}
          <span>บันทึก</span>
        </button>
        <button type="button" class="sv-nav-btn" data-tab="profile">
          ${ICONS.user}
          <span>โปรไฟล์</span>
        </button>
      </nav>
    `;

    this.rootEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = (btn as HTMLElement).dataset.tab as AppTab;
        this.switchTab(tab);
      });
    });

    this.renderTopBar();
    this.renderUploadTab();
  }

  private renderTopBar(): void {
    const topbar = this.rootEl.querySelector('#sv-topbar') as HTMLElement;
    const userLabel = this.session.publicProfile
      ? `@${this.session.publicProfile.username}`
      : this.session.uid
        ? 'สร้างโปรไฟล์'
        : 'เข้าสู่ระบบ';

    topbar.innerHTML = `
      <div class="sv-brand">
        ${ICONS.smartVideoLogo}
        <div class="sv-brand-titles">
          <span class="sv-brand-logo-text">${BRAND_LOGO_TEXT}</span>
          <span class="sv-brand-app-name">${APP_NAME}</span>
        </div>
      </div>
      <div class="sv-topbar-actions">
        ${
          this.session.isAdmin
            ? `<button type="button" class="sv-pill-btn sv-admin-pill" id="sv-top-admin-btn">
                 ${ICONS.shield}
                 <span>Admin</span>
               </button>`
            : ''
        }
        <button type="button" class="sv-pill-btn" id="sv-top-xr-btn" title="เปิดโหมด Spatial WebXR">
          ${ICONS.xr}
          <span>XR 3D</span>
        </button>
        <button type="button" class="sv-pill-btn" id="sv-top-auth-btn">
          <span>${escapeHtml(userLabel)}</span>
        </button>
      </div>
    `;

    topbar.querySelector('#sv-top-admin-btn')?.addEventListener('click', () => {
      void this.adminModal.open(this.session);
    });

    topbar.querySelector('#sv-top-xr-btn')?.addEventListener('click', () => {
      this.launchXRMode();
    });

    topbar.querySelector('#sv-top-auth-btn')?.addEventListener('click', () => {
      if (!this.session.uid) {
        this.openAuth();
      } else if (this.session.needsProfileSetup) {
        this.modalManager.openProfileEditorModal(this.session, true, () => this.reloadAuthState());
      } else {
        this.switchTab('profile');
      }
    });
  }

  private launchXRMode(): void {
    const xrButtons = Array.from(
      document.querySelectorAll('#XRButtonWrapper button')
    ) as HTMLButtonElement[];
    const simulatorBtn = xrButtons.find((b) =>
      b.textContent?.toLowerCase().includes('simulator')
    );
    const enterXrBtn = xrButtons.find(
      (b) => !b.textContent?.toLowerCase().includes('simulator') && !b.disabled
    );

    if (enterXrBtn && !enterXrBtn.textContent?.toLowerCase().includes('not supported')) {
      enterXrBtn.click();
    } else if (simulatorBtn) {
      simulatorBtn.click();
    } else {
      showToast('กำลังเตรียมระบบ XR Simulator...');
    }
  }

  switchTab(tab: AppTab): void {
    this.activeTab = tab;
    this.rootEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.tab === tab);
    });
    this.rootEl.querySelectorAll('.sv-tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `sv-panel-${tab}`);
    });

    if (tab !== 'foryou') {
      this.pauseAllFeedVideos();
    } else {
      this.playActiveFeedVideo();
    }

    if (tab === 'search') {
      void this.runSearch(this.searchQuery);
    } else if (tab === 'saved') {
      void this.loadSavedTab();
    } else if (tab === 'profile') {
      void this.loadProfileTab();
    } else if (tab === 'upload') {
      this.renderUploadTab();
    }
  }

  private startAuthListener(): void {
    this.authUnsubscribe = subscribeToAuth((session) => {
      this.session = session;
      this.renderTopBar();

      if (firebaseConnectionWarning) {
        showToast(firebaseConnectionWarning, 4500);
      }

      if (
        session.uid &&
        session.needsProfileSetup &&
        session.emailVerified &&
        this.onboardingShownForUid !== session.uid
      ) {
        this.onboardingShownForUid = session.uid;
        this.modalManager.openProfileEditorModal(session, true, () => this.reloadAuthState());
      }

      if (session.uid) {
        void this.hydrateFeedInteractions();
      } else {
        this.likedSet.clear();
        this.bookmarkedSet.clear();
        this.followingMap.clear();
      }

      if (this.activeTab === 'profile') void this.loadProfileTab();
      if (this.activeTab === 'saved') void this.loadSavedTab();
      if (this.activeTab === 'upload') this.renderUploadTab();
      this.renderForYouFeed();
    });
  }

  private async reloadAuthState(): Promise<void> {
    const { fetchAuthSession } = await import('../services/authService');
    const { auth } = await import('../services/firebase');
    this.session = await fetchAuthSession(auth.currentUser);
    this.renderTopBar();
    await this.hydrateFeedInteractions();
    if (this.activeTab === 'profile') await this.loadProfileTab();
    if (this.activeTab === 'saved') await this.loadSavedTab();
    this.renderForYouFeed();
  }

  private openAuth(): void {
    this.modalManager.openAuthModal(() => {
      void this.reloadAuthState();
    });
  }

  async refreshFeed(): Promise<void> {
    this.feedLoading = true;
    this.feedError = null;
    this.renderForYouFeed();

    try {
      const realVideos = await fetchForYouVideos(30);
      if (realVideos.length > 0) {
        this.videos = realVideos;
        this.isShowcaseMode = false;
      } else {
        this.videos = buildShowcaseFallbackVideos();
        this.isShowcaseMode = true;
      }
      this.activeVideoIndex = Math.min(
        this.activeVideoIndex,
        Math.max(0, this.videos.length - 1)
      );
      await this.hydrateFeedInteractions();
    } catch (err) {
      this.feedError = err instanceof Error ? err.message : 'โหลดฟีดวิดีโอไม่สำเร็จ';
      this.videos = buildShowcaseFallbackVideos();
      this.isShowcaseMode = true;
    } finally {
      this.feedLoading = false;
      this.renderForYouFeed();
      this.syncXRScene();
    }
  }

  private async hydrateFeedInteractions(): Promise<void> {
    const uid = this.session.uid;
    if (!uid || this.isShowcaseMode) return;

    await Promise.all(
      this.videos.slice(0, 12).map(async (v) => {
        const state = await getLikeAndBookmarkState(v.id, uid);
        if (state.liked) this.likedSet.add(v.id);
        else this.likedSet.delete(v.id);

        if (state.bookmarked) this.bookmarkedSet.add(v.id);
        else this.bookmarkedSet.delete(v.id);

        if (v.authorId !== uid && !this.followingMap.has(v.authorId)) {
          const isF = await checkIsFollowing(uid, v.authorId);
          this.followingMap.set(v.authorId, isF);
        }
      })
    );
    this.updateVisibleSlideBadges();
  }

  private renderForYouFeed(): void {
    const panel = this.rootEl.querySelector('#sv-panel-foryou') as HTMLElement;

    if (this.feedLoading) {
      panel.innerHTML = `
        <div class="sv-feed-wrapper" style="align-items:center;">
          <div class="sv-card" style="text-align:center; padding:24px;">
            <div style="font-weight:700; color:var(--crimson);">SMART VIDEO</div>
            <div style="font-size:13px; color:var(--text-muted); margin-top:6px;">กำลังโหลดวิดีโอ For You...</div>
          </div>
        </div>
      `;
      return;
    }

    const bannerHtml = this.isShowcaseMode
      ? `<div style="position:absolute; top:60px; left:50%; transform:translateX(-50%); z-index:25; width:min(92%, 440px); background:rgba(12,12,18,0.88); border:1px solid var(--border-red); border-radius:12px; padding:8px 12px; display:flex; align-items:center; justify-content:space-between; gap:8px;">
           <span style="font-size:11px; color:#fca5a5;">โหมดพรีวิวเริ่มต้น (ยังไม่มีวิดีโอในฐานข้อมูล)</span>
           <button type="button" id="sv-seed-banner-btn" class="sv-btn-primary" style="padding:5px 10px; font-size:11px; white-space:nowrap;">โหลดเข้าฐานข้อมูล</button>
         </div>`
      : '';

    panel.innerHTML = `
      <div class="sv-feed-wrapper">
        ${bannerHtml}
        <div class="sv-feed-scroller" id="sv-feed-scroller">
          ${this.videos.map((v, idx) => this.renderVideoSlideHtml(v, idx)).join('')}
        </div>
        <div class="sv-desktop-nav-arrows">
          <button type="button" class="sv-nav-arrow-btn" id="sv-prev-vid-btn" aria-label="วิดีโอก่อนหน้า">${ICONS.arrowUp}</button>
          <button type="button" class="sv-nav-arrow-btn" id="sv-next-vid-btn" aria-label="วิดีโอถัดไป">${ICONS.arrowDown}</button>
        </div>
      </div>
    `;

    panel.querySelector('#sv-seed-banner-btn')?.addEventListener('click', () => {
      void this.handleSeedStarterVideos();
    });

    panel.querySelector('#sv-prev-vid-btn')?.addEventListener('click', () => this.stepVideo(-1));
    panel.querySelector('#sv-next-vid-btn')?.addEventListener('click', () => this.stepVideo(1));

    const scroller = panel.querySelector('#sv-feed-scroller') as HTMLElement;
    this.setupVideoSlideEvents(scroller);
    this.setupIntersectionObserver(scroller);

    if (this.activeVideoIndex > 0 && scroller.children[this.activeVideoIndex]) {
      (scroller.children[this.activeVideoIndex] as HTMLElement).scrollIntoView({
        behavior: 'instant' as ScrollBehavior,
      });
    }
  }

  private renderVideoSlideHtml(v: VideoItem, idx: number): string {
    const liked = this.likedSet.has(v.id);
    const saved = this.bookmarkedSet.has(v.id);
    const isFollowing = this.followingMap.get(v.authorId) ?? false;
    const isSelf = this.session.uid === v.authorId;
    const initials = (v.authorDisplayName || v.authorUsername || 'S').slice(0, 1).toUpperCase();

    return `
      <article class="sv-video-slide" data-slide-index="${idx}" data-video-id="${escapeHtml(v.id)}">
        <video
          class="sv-video-el"
          playsinline
          loop
          preload="metadata"
          ${this.isMuted ? 'muted' : ''}
          poster="${escapeHtml(v.thumbnailUrl || '')}"
        ></video>
        <div class="sv-video-loading" data-loading="${escapeHtml(v.id)}">กำลังโหลดวิดีโอ...</div>
        <div class="sv-play-overlay-icon" data-play-icon="${escapeHtml(v.id)}">${ICONS.play}</div>
        <div class="sv-video-gradient-bottom"></div>

        <div class="sv-video-meta">
          <div class="sv-author-row">
            <span class="sv-author-handle">@${escapeHtml(v.authorUsername)}</span>
            ${
              !isSelf && !this.isShowcaseMode
                ? `<button type="button" class="sv-follow-chip ${isFollowing ? 'following' : ''}" data-follow-author="${escapeHtml(
                    v.authorId
                  )}">
                    ${isFollowing ? 'กำลังติดตาม' : '+ ติดตาม'}
                  </button>`
                : ''
            }
          </div>
          <p class="sv-video-title">${escapeHtml(v.title)}</p>
          ${v.description ? `<p class="sv-video-desc">${escapeHtml(v.description)}</p>` : ''}
          ${
            v.hashtags?.length
              ? `<div class="sv-tags-row">${v.hashtags
                  .map((h) => `<span class="sv-tag-chip">#${escapeHtml(h)}</span>`)
                  .join('')}</div>`
              : ''
          }
        </div>

        <div class="sv-action-rail">
          <div class="sv-avatar-badge" title="${escapeHtml(v.authorDisplayName)}">
            ${
              v.authorAvatarUrl
                ? `<img src="${escapeHtml(v.authorAvatarUrl)}" alt="${escapeHtml(v.authorUsername)}" referrerpolicy="no-referrer" />`
                : `<span>${escapeHtml(initials)}</span>`
            }
          </div>

          <button type="button" class="sv-rail-btn ${liked ? 'liked' : ''}" data-like-vid="${escapeHtml(v.id)}">
            <span class="sv-rail-circle">${ICONS.heart}</span>
            <span class="sv-rail-count" data-like-count="${escapeHtml(v.id)}">${v.likesCount}</span>
          </button>

          <button type="button" class="sv-rail-btn" data-comment-vid="${escapeHtml(v.id)}">
            <span class="sv-rail-circle">${ICONS.comment}</span>
            <span class="sv-rail-count" data-comment-count="${escapeHtml(v.id)}">${v.commentsCount}</span>
          </button>

          <button type="button" class="sv-rail-btn ${saved ? 'saved' : ''}" data-save-vid="${escapeHtml(v.id)}">
            <span class="sv-rail-circle">${ICONS.bookmark}</span>
            <span class="sv-rail-count" data-save-count="${escapeHtml(v.id)}">${v.bookmarksCount}</span>
          </button>

          <button type="button" class="sv-rail-btn" data-mute-btn>
            <span class="sv-rail-circle">${this.isMuted ? ICONS.volumeOff : ICONS.volumeOn}</span>
            <span class="sv-rail-count">${this.isMuted ? 'ปิดเสียง' : 'เสียง'}</span>
          </button>

          <button type="button" class="sv-rail-btn" data-report-vid="${escapeHtml(v.id)}" title="รายงานวิดีโอ">
            <span class="sv-rail-circle">${ICONS.flag}</span>
            <span class="sv-rail-count">รายงาน</span>
          </button>
        </div>
      </article>
    `;
  }

  private setupVideoSlideEvents(scroller: HTMLElement): void {
    scroller.querySelectorAll('.sv-video-slide').forEach((slideEl) => {
      const slide = slideEl as HTMLElement;
      const vidId = slide.dataset.videoId!;
      const videoData = this.videos.find((v) => v.id === vidId);
      const videoEl = slide.querySelector('video') as HTMLVideoElement;
      const loadingEl = slide.querySelector(`[data-loading="${vidId}"]`) as HTMLElement;
      const playIconEl = slide.querySelector(`[data-play-icon="${vidId}"]`) as HTMLElement;

      if (videoData) {
        void resolvePlayableVideoUrl(videoData.videoUrl)
          .then((playable) => {
            videoEl.src = playable;
          })
          .catch(() => {
            loadingEl.textContent = 'ไม่สามารถเล่นวิดีโอนี้ได้';
          });
      }

      videoEl.addEventListener('canplay', () => {
        loadingEl.style.display = 'none';
      });
      videoEl.addEventListener('waiting', () => {
        loadingEl.style.display = 'block';
      });
      videoEl.addEventListener('playing', () => {
        loadingEl.style.display = 'none';
        playIconEl.classList.remove('visible');
      });
      videoEl.addEventListener('error', () => {
        loadingEl.textContent = 'โหลดวิดีโอไม่สำเร็จ';
        loadingEl.style.display = 'block';
      });

      videoEl.addEventListener('click', () => {
        if (videoEl.paused) {
          void videoEl.play().catch(() => {});
          playIconEl.classList.remove('visible');
        } else {
          videoEl.pause();
          playIconEl.classList.add('visible');
        }
      });

      slide.querySelector(`[data-like-vid="${vidId}"]`)?.addEventListener('click', () => {
        void this.handleToggleLike(vidId);
      });
      slide.querySelector(`[data-save-vid="${vidId}"]`)?.addEventListener('click', () => {
        void this.handleToggleBookmark(vidId);
      });
      slide.querySelector(`[data-comment-vid="${vidId}"]`)?.addEventListener('click', () => {
        if (this.isShowcaseMode) {
          showToast('กรุณาเข้าสู่ระบบและกด "โหลดเข้าฐานข้อมูล" เพื่อคอมเมนต์จริง');
          return;
        }
        if (!videoData) return;
        this.modalManager.openCommentsDrawer(
          videoData,
          this.session,
          (delta) => {
            videoData.commentsCount = Math.max(0, videoData.commentsCount + delta);
            const countEl = this.rootEl.querySelector(`[data-comment-count="${vidId}"]`);
            if (countEl) countEl.textContent = String(videoData.commentsCount);
            this.syncXRScene();
          },
          () => this.openAuth()
        );
      });
      slide.querySelector(`[data-report-vid="${vidId}"]`)?.addEventListener('click', () => {
        if (this.isShowcaseMode) {
          showToast('โหมดพรีวิวไม่สามารถส่งรายงานได้');
          return;
        }
        if (videoData) {
          this.modalManager.openReportModal(videoData, this.session, () => this.openAuth());
        }
      });
      slide.querySelector('[data-mute-btn]')?.addEventListener('click', () => {
        this.isMuted = !this.isMuted;
        this.rootEl.querySelectorAll('.sv-video-el').forEach((el) => {
          (el as HTMLVideoElement).muted = this.isMuted;
        });
        this.rootEl.querySelectorAll('[data-mute-btn]').forEach((btn) => {
          const circle = btn.querySelector('.sv-rail-circle');
          const txt = btn.querySelector('.sv-rail-count');
          if (circle) circle.innerHTML = this.isMuted ? ICONS.volumeOff : ICONS.volumeOn;
          if (txt) txt.textContent = this.isMuted ? 'ปิดเสียง' : 'เสียง';
        });
      });

      const followBtn = slide.querySelector('[data-follow-author]') as HTMLElement | null;
      followBtn?.addEventListener('click', () => {
        if (videoData) void this.handleToggleFollow(videoData.authorId);
      });
    });
  }

  private setupIntersectionObserver(scroller: HTMLElement): void {
    this.feedObserver?.disconnect();
    this.feedObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const slide = entry.target as HTMLElement;
          const videoEl = slide.querySelector('video') as HTMLVideoElement | null;
          const idx = Number(slide.dataset.slideIndex ?? '0');
          const vidId = slide.dataset.videoId;
          if (!videoEl) return;

          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            this.activeVideoIndex = idx;
            if (this.activeTab === 'foryou') {
              void videoEl.play().catch(() => {
                // Autoplay with sound may require mute on first interaction
                videoEl.muted = true;
                this.isMuted = true;
                void videoEl.play().catch(() => {});
              });
            }
            if (vidId && !this.isShowcaseMode && this.session.emailVerified && !this.viewedSet.has(vidId)) {
              this.viewedSet.add(vidId);
              void incrementViewCount(vidId);
            }
            this.syncXRScene();
          } else {
            videoEl.pause();
          }
        });
      },
      { root: scroller, threshold: [0.65] }
    );

    scroller.querySelectorAll('.sv-video-slide').forEach((s) => this.feedObserver?.observe(s));
  }

  private pauseAllFeedVideos(): void {
    this.rootEl.querySelectorAll('.sv-video-el').forEach((v) => {
      (v as HTMLVideoElement).pause();
    });
  }

  private playActiveFeedVideo(): void {
    const scroller = this.rootEl.querySelector('#sv-feed-scroller');
    if (!scroller) return;
    const activeSlide = scroller.children[this.activeVideoIndex] as HTMLElement | undefined;
    const videoEl = activeSlide?.querySelector('video') as HTMLVideoElement | undefined;
    if (videoEl) {
      void videoEl.play().catch(() => {});
    }
  }

  stepVideo(delta: number): void {
    if (this.videos.length === 0) return;
    const nextIdx = Math.max(0, Math.min(this.videos.length - 1, this.activeVideoIndex + delta));
    if (nextIdx === this.activeVideoIndex) return;
    this.activeVideoIndex = nextIdx;
    const scroller = this.rootEl.querySelector('#sv-feed-scroller');
    const targetSlide = scroller?.children[nextIdx] as HTMLElement | undefined;
    targetSlide?.scrollIntoView({ behavior: 'smooth' });
    this.syncXRScene();
  }

  private bindGlobalKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (this.activeTab !== 'foryou') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.stepVideo(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.stepVideo(-1);
      }
    });
  }

  private syncXRScene(forceXrActive?: boolean): void {
    if (!this.xrScene) return;
    const current = this.videos[this.activeVideoIndex] ?? null;
    const liked = current ? this.likedSet.has(current.id) : false;
    const saved = current ? this.bookmarkedSet.has(current.id) : false;
    const xrActive = forceXrActive ?? this.rootEl.classList.contains('sv-xr-active');
    void this.xrScene.syncVideo(current, liked, saved, xrActive);
  }

  private requireVerifiedUser(): boolean {
    if (!this.session.uid) {
      this.openAuth();
      return false;
    }
    if (this.session.needsProfileSetup) {
      this.modalManager.openProfileEditorModal(this.session, true, () => this.reloadAuthState());
      return false;
    }
    if (this.session.isSuspended) {
      showToast('บัญชีของคุณถูกระงับการใช้งาน ไม่สามารถดำเนินการนี้ได้');
      return false;
    }
    return true;
  }

  async handleToggleLike(videoId: string): Promise<void> {
    if (this.isShowcaseMode) {
      showToast('กรุณาเข้าสู่ระบบและกด "โหลดเข้าฐานข้อมูล" ก่อนกดไลก์');
      return;
    }
    if (!this.requireVerifiedUser() || !this.session.uid) return;
    const video = this.videos.find((v) => v.id === videoId);
    if (!video) return;

    const currentlyLiked = this.likedSet.has(videoId);
    try {
      const nextLiked = await toggleLikeVideo(videoId, this.session.uid, currentlyLiked);
      if (nextLiked) {
        this.likedSet.add(videoId);
        video.likesCount += 1;
      } else {
        this.likedSet.delete(videoId);
        video.likesCount = Math.max(0, video.likesCount - 1);
      }
      this.updateVisibleSlideBadges();
      this.syncXRScene();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'กดไลก์ไม่สำเร็จ');
    }
  }

  async handleToggleBookmark(videoId: string): Promise<void> {
    if (this.isShowcaseMode) {
      showToast('กรุณาเข้าสู่ระบบและกด "โหลดเข้าฐานข้อมูล" ก่อนบันทึกวิดีโอ');
      return;
    }
    if (!this.requireVerifiedUser() || !this.session.uid) return;
    const video = this.videos.find((v) => v.id === videoId);
    if (!video) return;

    const currentlySaved = this.bookmarkedSet.has(videoId);
    try {
      const nextSaved = await toggleBookmarkVideo(videoId, this.session.uid, currentlySaved);
      if (nextSaved) {
        this.bookmarkedSet.add(videoId);
        video.bookmarksCount += 1;
        showToast('บันทึกวิดีโอเรียบร้อย');
      } else {
        this.bookmarkedSet.delete(videoId);
        video.bookmarksCount = Math.max(0, video.bookmarksCount - 1);
        showToast('ยกเลิกการบันทึกแล้ว');
      }
      this.updateVisibleSlideBadges();
      this.syncXRScene();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'บันทึกวิดีโอไม่สำเร็จ');
    }
  }

  private async handleToggleFollow(authorId: string): Promise<void> {
    if (!this.requireVerifiedUser() || !this.session.uid) return;
    const current = this.followingMap.get(authorId) ?? false;
    try {
      const next = await toggleFollowUser(this.session.uid, authorId, current);
      this.followingMap.set(authorId, next);
      showToast(next ? 'ติดตามผู้ใช้งานแล้ว' : 'เลิกติดตามแล้ว');
      this.updateVisibleSlideBadges();
      if (this.activeTab === 'search') {
        this.renderSearchPanel();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ไม่สามารถติดตามได้');
    }
  }

  private updateVisibleSlideBadges(): void {
    this.videos.forEach((v) => {
      const likeBtn = this.rootEl.querySelector(`[data-like-vid="${v.id}"]`);
      const likeCount = this.rootEl.querySelector(`[data-like-count="${v.id}"]`);
      if (likeBtn) likeBtn.classList.toggle('liked', this.likedSet.has(v.id));
      if (likeCount) likeCount.textContent = String(v.likesCount);

      const saveBtn = this.rootEl.querySelector(`[data-save-vid="${v.id}"]`);
      const saveCount = this.rootEl.querySelector(`[data-save-count="${v.id}"]`);
      if (saveBtn) saveBtn.classList.toggle('saved', this.bookmarkedSet.has(v.id));
      if (saveCount) saveCount.textContent = String(v.bookmarksCount);
    });

    this.rootEl.querySelectorAll('[data-follow-author]').forEach((el) => {
      const authorId = (el as HTMLElement).dataset.followAuthor!;
      const following = this.followingMap.get(authorId) ?? false;
      el.classList.toggle('following', following);
      el.textContent = following ? 'กำลังติดตาม' : '+ ติดตาม';
    });
  }

  private async handleSeedStarterVideos(): Promise<void> {
    if (!this.requireVerifiedUser() || !this.session.publicProfile) return;
    try {
      showToast('กำลังสร้างชุดวิดีโอตัวอย่างลง Firestore...');
      await seedStarterVideos(this.session.publicProfile);
      showToast('โหลดชุดวิดีโอตัวอย่างเรียบร้อย!');
      await this.refreshFeed();
      await this.reloadAuthState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'โหลดชุดวิดีโอไม่สำเร็จ');
    }
  }

  // --- SEARCH TAB ---
  private async runSearch(keyword: string): Promise<void> {
    this.searchQuery = keyword;
    this.searchLoading = true;
    this.renderSearchPanel();
    try {
      this.searchResults = await searchVideosAndUsers(keyword);
      if (this.session.uid) {
        await Promise.all(
          this.searchResults.users
            .filter((u) => u.uid !== this.session.uid)
            .map(async (u) => {
              const isF = await checkIsFollowing(this.session.uid!, u.uid);
              this.followingMap.set(u.uid, isF);
            })
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ค้นหาไม่สำเร็จ');
    } finally {
      this.searchLoading = false;
      this.renderSearchPanel();
    }
  }

  private renderSearchPanel(): void {
    const panel = this.rootEl.querySelector('#sv-panel-search') as HTMLElement;
    const { videos, users } = this.searchResults;

    panel.innerHTML = `
      <div class="sv-page-container">
        <h2 class="sv-section-title">ค้นหาผู้ใช้และวิดีโอ</h2>
        <div class="sv-card" style="display:flex; gap:8px;">
          <input id="sv-search-input" class="sv-input" value="${escapeHtml(this.searchQuery)}" placeholder="ค้นหาชื่อคลิป, #แฮชแท็ก, หรือ @username..." />
          <button type="button" id="sv-search-btn" class="sv-btn-primary" style="white-space:nowrap;">ค้นหา</button>
        </div>

        <div class="sv-tabs-inline">
          <button type="button" class="sv-chip-tab" data-quick-tag="">ทั้งหมด</button>
          <button type="button" class="sv-chip-tab" data-quick-tag="SmartVideo">#SmartVideo</button>
          <button type="button" class="sv-chip-tab" data-quick-tag="WebXR">#WebXR</button>
          <button type="button" class="sv-chip-tab" data-quick-tag="Trending">#Trending</button>
        </div>

        ${
          this.searchLoading
            ? `<div style="text-align:center; padding:32px; color:var(--text-muted);">กำลังค้นหาในฐานข้อมูล...</div>`
            : `
              <h3 style="font-size:14px; color:var(--text-muted); margin:12px 0 8px;">ผู้ใช้งาน (${users.length})</h3>
              ${
                users.length === 0
                  ? `<div class="sv-card" style="font-size:13px; color:var(--text-muted);">ไม่พบผู้ใช้งานที่ตรงกับคำค้นหา</div>`
                  : users
                      .map((u) => {
                        const isSelf = u.uid === this.session.uid;
                        const following = this.followingMap.get(u.uid) ?? false;
                        return `
                          <div class="sv-user-row">
                            <div class="sv-user-row-left">
                              <div class="sv-avatar-badge" style="width:40px; height:40px; flex-shrink:0;">
                                ${
                                  u.avatarUrl
                                    ? `<img src="${escapeHtml(u.avatarUrl)}" alt="${escapeHtml(u.username)}" referrerpolicy="no-referrer" />`
                                    : `<span>${escapeHtml((u.displayName || 'U').slice(0, 1).toUpperCase())}</span>`
                                }
                              </div>
                              <div style="min-width:0;">
                                <div style="font-weight:700; font-size:14px;">${escapeHtml(u.displayName)}</div>
                                <div style="font-size:12px; color:var(--crimson);">@${escapeHtml(u.username)} · ${u.followersCount} ผู้ติดตาม</div>
                              </div>
                            </div>
                            ${
                              !isSelf
                                ? `<button type="button" class="${following ? 'sv-btn-secondary' : 'sv-btn-primary'}" style="padding:7px 12px; font-size:12px;" data-search-follow="${escapeHtml(
                                    u.uid
                                  )}">${following ? 'กำลังติดตาม' : 'ติดตาม'}</button>`
                                : `<span style="font-size:11px; color:var(--text-muted);">คุณ</span>`
                            }
                          </div>
                        `;
                      })
                      .join('')
              }

              <h3 style="font-size:14px; color:var(--text-muted); margin:16px 0 8px;">วิดีโอ (${videos.length})</h3>
              ${
                videos.length === 0
                  ? `<div class="sv-card" style="font-size:13px; color:var(--text-muted);">ไม่พบวิดีโอที่ตรงกับคำค้นหา</div>`
                  : `<div class="sv-video-grid">${videos
                      .map(
                        (v) => `
                        <div class="sv-grid-card" data-open-video="${escapeHtml(v.id)}">
                          ${
                            v.thumbnailUrl
                              ? `<img src="${escapeHtml(v.thumbnailUrl)}" alt="${escapeHtml(v.title)}" referrerpolicy="no-referrer" />`
                              : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:radial-gradient(circle at center, rgba(255,30,66,0.22), #0a0a0e); color:var(--crimson);"><div style="width:40px; height:40px;">${ICONS.play}</div></div>`
                          }
                          <div class="sv-grid-card-overlay">
                            <div class="sv-grid-card-title">${escapeHtml(v.title)}</div>
                            <div class="sv-grid-card-sub">@${escapeHtml(v.authorUsername)} · ${v.likesCount} ไลก์</div>
                          </div>
                        </div>
                      `
                      )
                      .join('')}</div>`
              }
            `
        }
      </div>
    `;

    const input = panel.querySelector('#sv-search-input') as HTMLInputElement;
    panel.querySelector('#sv-search-btn')?.addEventListener('click', () => {
      void this.runSearch(input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.runSearch(input.value);
    });
    panel.querySelectorAll('[data-quick-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = (btn as HTMLElement).dataset.quickTag || '';
        void this.runSearch(tag);
      });
    });
    panel.querySelectorAll('[data-search-follow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = (btn as HTMLElement).dataset.searchFollow!;
        void this.handleToggleFollow(uid);
      });
    });
    panel.querySelectorAll('[data-open-video]').forEach((card) => {
      card.addEventListener('click', () => {
        const vidId = (card as HTMLElement).dataset.openVideo!;
        const targetVideo = videos.find((v) => v.id === vidId);
        if (targetVideo) this.jumpToVideoInFeed(targetVideo);
      });
    });
  }

  private jumpToVideoInFeed(video: VideoItem): void {
    let idx = this.videos.findIndex((v) => v.id === video.id);
    if (idx === -1 || this.isShowcaseMode) {
      if (this.isShowcaseMode) {
        this.videos = [video];
        this.isShowcaseMode = false;
        idx = 0;
      } else {
        this.videos.unshift(video);
        idx = 0;
      }
    }
    this.activeVideoIndex = idx;
    this.switchTab('foryou');
    this.renderForYouFeed();
    this.syncXRScene();
  }

  // --- UPLOAD TAB ---
  private renderUploadTab(): void {
    const panel = this.rootEl.querySelector('#sv-panel-upload') as HTMLElement;
    const providers = storageProviderManager.listProviders();

    panel.innerHTML = `
      <div class="sv-page-container">
        <h2 class="sv-section-title">อัปโหลดวิดีโอใหม่</h2>

        ${
          !this.session.uid
            ? `<div class="sv-card" style="text-align:center;">
                 <div style="font-weight:700; margin-bottom:8px;">กรุณาเข้าสู่ระบบก่อนอัปโหลดวิดีโอ</div>
                 <button type="button" id="sv-upload-login-btn" class="sv-btn-primary">เข้าสู่ระบบ / สมัครสมาชิก</button>
               </div>`
            : this.session.isSuspended
              ? `<div class="sv-card" style="border-color:var(--crimson); color:#ff6b81;">
                   บัญชีของคุณถูกระงับการใช้งานชั่วคราว ไม่สามารถอัปโหลดวิดีโอได้
                 </div>`
              : `<form id="sv-upload-form" class="sv-card">
                   <div class="sv-field-group">
                     <label class="sv-field-label">ระบบจัดเก็บวิดีโอ (Pluggable Storage Provider)</label>
                     <select id="sv-storage-provider" class="sv-select">
                       ${providers
                         .map(
                           (p) =>
                             `<option value="${p.id}" ${
                               p.id === this.selectedProvider ? 'selected' : ''
                             }>${escapeHtml(p.label)}</option>`
                         )
                         .join('')}
                     </select>
                     <div style="font-size:11px; color:var(--text-muted);" id="sv-provider-desc">
                       ${escapeHtml(storageProviderManager.getProvider(this.selectedProvider).description)}
                     </div>
                   </div>

                   ${
                     this.selectedProvider === 'custom_cdn'
                       ? `<div class="sv-field-group">
                            <label class="sv-field-label">Upload Endpoint หรือ ลิงก์วิดีโอ MP4 โดยตรง</label>
                            <input id="sv-cdn-url" class="sv-input" placeholder="https://.../video.mp4 หรือ Upload API URL" />
                          </div>`
                       : ''
                   }

                   <div class="sv-field-group">
                     <label class="sv-field-label">เลือกไฟล์วิดีโอจากเครื่อง (MP4, WebM, MOV)</label>
                     <input id="sv-video-file" type="file" accept="video/*" class="sv-input" />
                   </div>

                   <div id="sv-upload-preview-wrap" style="display:${
                     this.uploadPreviewObjectUrl ? 'block' : 'none'
                   }; margin-bottom:12px;">
                     <video id="sv-upload-preview" controls playsinline style="width:100%; max-height:260px; border-radius:12px; background:#000;" src="${
                       this.uploadPreviewObjectUrl || ''
                     }"></video>
                   </div>

                   <div class="sv-field-group">
                     <label class="sv-field-label">ชื่อคลิปวิดีโอ</label>
                     <input id="sv-upload-title" class="sv-input" maxlength="${VALIDATION.VIDEO_TITLE_MAX}" placeholder="เช่น โชว์สเต็ปแดนซ์สุดเดือด..." required />
                   </div>

                   <div class="sv-field-group">
                     <label class="sv-field-label">คำอธิบาย</label>
                     <textarea id="sv-upload-desc" class="sv-textarea" rows="3" maxlength="${VALIDATION.VIDEO_DESC_MAX}" placeholder="เล่าเรื่องราวของวิดีโอนี้..."></textarea>
                   </div>

                   <div class="sv-field-group">
                     <label class="sv-field-label">แฮชแท็ก (คั่นด้วยเว้นวรรคหรือจุลภาค)</label>
                     <input id="sv-upload-tags" class="sv-input" placeholder="SmartVideo, ตลก, เพลงฮิต" />
                   </div>

                   <div id="sv-upload-progress-wrap" style="display:none; margin-bottom:12px;">
                     <div style="font-size:12px; margin-bottom:4px;" id="sv-upload-progress-text">กำลังอัปโหลด 0%</div>
                     <div style="height:8px; background:#0a0a0e; border-radius:999px; overflow:hidden; border:1px solid var(--border-subtle);">
                       <div id="sv-upload-progress-bar" style="height:100%; width:0%; background:var(--crimson); transition:width 0.2s;"></div>
                     </div>
                   </div>

                   <button type="submit" id="sv-upload-submit" class="sv-btn-primary" style="width:100%;">
                     เผยแพร่วิดีโอลง For You
                   </button>
                 </form>`
        }
      </div>
    `;

    panel.querySelector('#sv-upload-login-btn')?.addEventListener('click', () => this.openAuth());

    const providerSelect = panel.querySelector('#sv-storage-provider') as HTMLSelectElement | null;
    providerSelect?.addEventListener('change', () => {
      this.selectedProvider = providerSelect.value as StorageProviderId;
      this.renderUploadTab();
    });

    const fileInput = panel.querySelector('#sv-video-file') as HTMLInputElement | null;
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0] ?? null;
      this.selectedUploadFile = file;
      if (this.uploadPreviewObjectUrl) {
        URL.revokeObjectURL(this.uploadPreviewObjectUrl);
        this.uploadPreviewObjectUrl = null;
      }
      if (file) {
        this.uploadPreviewObjectUrl = URL.createObjectURL(file);
        const wrap = panel.querySelector('#sv-upload-preview-wrap') as HTMLElement;
        const vid = panel.querySelector('#sv-upload-preview') as HTMLVideoElement;
        wrap.style.display = 'block';
        vid.src = this.uploadPreviewObjectUrl;
      }
    });

    const form = panel.querySelector('#sv-upload-form') as HTMLFormElement | null;
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleUploadSubmit(panel);
    });
  }

  private async handleUploadSubmit(panel: HTMLElement): Promise<void> {
    if (!this.requireVerifiedUser() || !this.session.uid || !this.session.publicProfile) return;

    const title = (panel.querySelector('#sv-upload-title') as HTMLInputElement).value.trim();
    const description = (panel.querySelector('#sv-upload-desc') as HTMLTextAreaElement).value.trim();
    const tagsRaw = (panel.querySelector('#sv-upload-tags') as HTMLInputElement).value;
    const hashtags = tagsRaw
      .split(/[\s,]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    const cdnUrlInput = panel.querySelector('#sv-cdn-url') as HTMLInputElement | null;
    const directUrl = cdnUrlInput?.value.trim() || '';

    const submitBtn = panel.querySelector('#sv-upload-submit') as HTMLButtonElement;
    const progWrap = panel.querySelector('#sv-upload-progress-wrap') as HTMLElement;
    const progText = panel.querySelector('#sv-upload-progress-text') as HTMLElement;
    const progBar = panel.querySelector('#sv-upload-progress-bar') as HTMLElement;

    if (!this.selectedUploadFile && !(this.selectedProvider === 'custom_cdn' && directUrl.startsWith('http'))) {
      showToast('กรุณาเลือกไฟล์วิดีโอจากเครื่องก่อนอัปโหลด');
      return;
    }

    submitBtn.disabled = true;
    progWrap.style.display = 'block';
    progText.textContent = 'กำลังเตรียมวิดีโอ...';
    progBar.style.width = '10%';

    const videoId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      let videoUrl = directUrl;
      let thumbnailUrl = '';
      let durationSec = 15;
      let usedProvider: StorageProviderId = this.selectedProvider;

      if (this.selectedUploadFile) {
        if (this.selectedProvider === 'custom_cdn' && directUrl) {
          customCdnStorageProvider.setEndpoint(directUrl);
        }
        const provider = storageProviderManager.getProvider(this.selectedProvider);
        const result = await provider.upload({
          file: this.selectedUploadFile,
          uid: this.session.uid,
          videoId,
          onProgress: (pct) => {
            progText.textContent = `กำลังอัปโหลด ${pct}%`;
            progBar.style.width = `${pct}%`;
          },
        });
        videoUrl = result.videoUrl;
        thumbnailUrl = result.thumbnailUrl;
        durationSec = result.durationSec;
        usedProvider = result.providerId;
      }

      progText.textContent = 'กำลังบันทึกข้อมูลลง Firestore...';
      progBar.style.width = '92%';

      const created = await createVideoPost({
        videoId,
        author: this.session.publicProfile,
        title,
        description,
        hashtags,
        videoUrl,
        thumbnailUrl,
        storageProvider: usedProvider,
        durationSec,
      });

      this.selectedUploadFile = null;
      if (this.uploadPreviewObjectUrl) {
        URL.revokeObjectURL(this.uploadPreviewObjectUrl);
        this.uploadPreviewObjectUrl = null;
      }
      showToast('อัปโหลดวิดีโอสำเร็จ!');
      await this.refreshFeed();
      await this.reloadAuthState();
      this.jumpToVideoInFeed(created);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'อัปโหลดวิดีโอไม่สำเร็จ');
      submitBtn.disabled = false;
      progWrap.style.display = 'none';
    }
  }

  // --- SAVED TAB ---
  private async loadSavedTab(): Promise<void> {
    const panel = this.rootEl.querySelector('#sv-panel-saved') as HTMLElement;
    if (!this.session.uid) {
      panel.innerHTML = `
        <div class="sv-page-container">
          <h2 class="sv-section-title">วิดีโอที่บันทึกไว้</h2>
          <div class="sv-card" style="text-align:center;">
            <div style="color:var(--text-muted); margin-bottom:12px;">เข้าสู่ระบบเพื่อดูรายการวิดีโอที่คุณบันทึกไว้</div>
            <button type="button" id="sv-saved-login" class="sv-btn-primary">เข้าสู่ระบบ</button>
          </div>
        </div>
      `;
      panel.querySelector('#sv-saved-login')?.addEventListener('click', () => this.openAuth());
      return;
    }

    panel.innerHTML = `
      <div class="sv-page-container">
        <h2 class="sv-section-title">วิดีโอที่บันทึกไว้</h2>
        <div style="color:var(--text-muted); font-size:13px;">กำลังโหลดรายการที่บันทึก...</div>
      </div>
    `;

    try {
      this.savedVideos = await fetchSavedVideos(this.session.uid);
      panel.innerHTML = `
        <div class="sv-page-container">
          <h2 class="sv-section-title">วิดีโอที่บันทึกไว้ (${this.savedVideos.length})</h2>
          ${
            this.savedVideos.length === 0
              ? `<div class="sv-card" style="text-align:center; color:var(--text-muted);">ยังไม่มีวิดีโอที่บันทึก กดไอคอนคั่นหนังสือในหน้า For You เพื่อบันทึกเก็บไว้ดูภายหลัง</div>`
              : `<div class="sv-video-grid">${this.savedVideos
                  .map(
                    (v) => `
                    <div class="sv-grid-card" data-saved-play="${escapeHtml(v.id)}">
                      ${
                        v.thumbnailUrl
                          ? `<img src="${escapeHtml(v.thumbnailUrl)}" alt="${escapeHtml(v.title)}" referrerpolicy="no-referrer" />`
                          : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:radial-gradient(circle at center, rgba(255,30,66,0.22), #0a0a0e); color:var(--crimson);"><div style="width:40px; height:40px;">${ICONS.play}</div></div>`
                      }
                      <div class="sv-grid-card-overlay">
                        <div class="sv-grid-card-title">${escapeHtml(v.title)}</div>
                        <div class="sv-grid-card-sub">@${escapeHtml(v.authorUsername)}</div>
                      </div>
                    </div>
                  `
                  )
                  .join('')}</div>`
          }
        </div>
      `;
      panel.querySelectorAll('[data-saved-play]').forEach((card) => {
        card.addEventListener('click', () => {
          const id = (card as HTMLElement).dataset.savedPlay!;
          const v = this.savedVideos.find((x) => x.id === id);
          if (v) this.jumpToVideoInFeed(v);
        });
      });
    } catch (err) {
      panel.innerHTML = `
        <div class="sv-page-container">
          <h2 class="sv-section-title">วิดีโอที่บันทึกไว้</h2>
          <div class="sv-card" style="color:#ff6b81;">โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(
            err instanceof Error ? err.message : 'Error'
          )}</div>
        </div>
      `;
    }
  }

  // --- PROFILE TAB ---
  private async refreshProfileAndSaved(): Promise<void> {
    if (this.activeTab === 'profile') await this.loadProfileTab();
    if (this.activeTab === 'saved') await this.loadSavedTab();
  }

  private async loadProfileTab(): Promise<void> {
    const panel = this.rootEl.querySelector('#sv-panel-profile') as HTMLElement;

    if (!this.session.uid) {
      panel.innerHTML = `
        <div class="sv-page-container">
          <div class="sv-profile-hero">
            <div style="margin-bottom:10px;">${ICONS.smartVideoLogo}</div>
            <h2 style="margin:0; font-size:20px;">${APP_NAME} · ${BRAND_LOGO_TEXT}</h2>
            <p style="font-size:13px; color:var(--text-muted); margin:8px 0 16px;">
              สมัครสมาชิกหรือเข้าสู่ระบบเพื่อสร้างโปรไฟล์ อัปโหลดวิดีโอ ติดตามครีเอเตอร์ และซิงค์ข้อมูลข้ามอุปกรณ์
            </p>
            <button type="button" id="sv-prof-login-btn" class="sv-btn-primary">เข้าสู่ระบบ / สมัครสมาชิก</button>
          </div>
        </div>
      `;
      panel.querySelector('#sv-prof-login-btn')?.addEventListener('click', () => this.openAuth());
      return;
    }

    if (this.session.needsProfileSetup || !this.session.publicProfile) {
      panel.innerHTML = `
        <div class="sv-page-container">
          <div class="sv-card" style="text-align:center;">
            <h3 style="margin-top:0;">ตั้งค่าโปรไฟล์ของคุณ</h3>
            <p style="font-size:13px; color:var(--text-muted);">กรุณาตั้ง @username และชื่อแสดงผลก่อนเริ่มใช้งาน</p>
            <button type="button" id="sv-prof-setup-btn" class="sv-btn-primary">สร้างโปรไฟล์ตอนนี้</button>
          </div>
        </div>
      `;
      panel.querySelector('#sv-prof-setup-btn')?.addEventListener('click', () => {
        this.modalManager.openProfileEditorModal(this.session, true, () => this.reloadAuthState());
      });
      return;
    }

    const pub = this.session.publicProfile;
    try {
      this.myVideos = await fetchUserVideos(pub.uid);
    } catch {
      this.myVideos = [];
    }

    const initials = (pub.displayName || pub.username || 'U').slice(0, 1).toUpperCase();

    panel.innerHTML = `
      <div class="sv-page-container">
        ${
          this.session.isSuspended
            ? `<div class="sv-card" style="border-color:var(--crimson); background:rgba(255,30,66,0.14);">
                 <strong style="color:#ff6b81;">บัญชีนี้ถูกระงับการใช้งาน</strong>
                 <div style="font-size:12px; margin-top:4px;">${escapeHtml(
                   this.session.privateProfile?.suspendedReason || 'ละเมิดกฎชุมชน'
                 )}</div>
               </div>`
            : ''
        }

        <div class="sv-profile-hero">
          <div class="sv-profile-avatar-lg">
            ${
              pub.avatarUrl
                ? `<img src="${escapeHtml(pub.avatarUrl)}" alt="${escapeHtml(pub.username)}" referrerpolicy="no-referrer" />`
                : `<span>${escapeHtml(initials)}</span>`
            }
          </div>
          <div style="font-size:18px; font-weight:800;">${escapeHtml(pub.displayName)}</div>
          <div style="font-size:13px; color:var(--crimson); font-weight:600;">@${escapeHtml(pub.username)}</div>
          <div style="font-size:13px; color:var(--text-muted); margin-top:6px; max-width:420px;">${escapeHtml(
            pub.bio || 'ยังไม่มีคำแนะนำตัว'
          )}</div>

          <div class="sv-stats-row">
            <div class="sv-stat-item">
              <span class="sv-stat-num">${pub.followingCount}</span>
              <span class="sv-stat-label">กำลังติดตาม</span>
            </div>
            <div class="sv-stat-item">
              <span class="sv-stat-num">${pub.followersCount}</span>
              <span class="sv-stat-label">ผู้ติดตาม</span>
            </div>
            <div class="sv-stat-item">
              <span class="sv-stat-num">${pub.videosCount}</span>
              <span class="sv-stat-label">วิดีโอ</span>
            </div>
          </div>

          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:8px;">
            <button type="button" id="sv-edit-profile-btn" class="sv-btn-secondary">
              ${ICONS.edit}
              <span>แก้ไขโปรไฟล์</span>
            </button>
            ${
              this.session.isAdmin
                ? `<button type="button" id="sv-open-admin-btn" class="sv-btn-primary">
                     ${ICONS.shield}
                     <span>Admin Dashboard</span>
                   </button>`
                : ''
            }
            <button type="button" id="sv-seed-videos-btn" class="sv-btn-secondary">เพิ่มวิดีโอตัวอย่าง 4 คลิป</button>
            <button type="button" id="sv-logout-btn" class="sv-btn-danger">ออกจากระบบ</button>
          </div>
        </div>

        <h3 style="font-size:15px; font-weight:700; margin:0 0 10px;">วิดีโอของฉัน (${this.myVideos.length})</h3>
        ${
          this.myVideos.length === 0
            ? `<div class="sv-card" style="text-align:center; color:var(--text-muted);">คุณยังไม่ได้อัปโหลดวิดีโอ กดปุ่ม + ด้านล่างเพื่ออัปโหลดคลิปแรกเลย!</div>`
            : `<div class="sv-video-grid">${this.myVideos
                .map(
                  (v) => `
                  <div class="sv-grid-card" data-my-play="${escapeHtml(v.id)}">
                    ${
                      v.thumbnailUrl
                        ? `<img src="${escapeHtml(v.thumbnailUrl)}" alt="${escapeHtml(v.title)}" referrerpolicy="no-referrer" />`
                        : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:radial-gradient(circle at center, rgba(255,30,66,0.22), #0a0a0e); color:var(--crimson);"><div style="width:40px; height:40px;">${ICONS.play}</div></div>`
                    }
                    <div class="sv-grid-card-overlay">
                      <div class="sv-grid-card-title">${escapeHtml(v.title)}</div>
                      <div class="sv-grid-card-sub">${v.likesCount} ไลก์ · ${v.commentsCount} คอมเมนต์</div>
                      <button type="button" class="sv-btn-danger" style="margin-top:6px; width:100%; padding:4px 8px;" data-my-del="${escapeHtml(
                        v.id
                      )}">ลบ</button>
                    </div>
                  </div>
                `
                )
                .join('')}</div>`
        }
      </div>
    `;

    panel.querySelector('#sv-edit-profile-btn')?.addEventListener('click', () => {
      this.modalManager.openProfileEditorModal(this.session, false, () => this.reloadAuthState());
    });
    panel.querySelector('#sv-open-admin-btn')?.addEventListener('click', () => {
      void this.adminModal.open(this.session);
    });
    panel.querySelector('#sv-seed-videos-btn')?.addEventListener('click', () => {
      void this.handleSeedStarterVideos();
    });
    panel.querySelector('#sv-logout-btn')?.addEventListener('click', async () => {
      await logOut();
      showToast('ออกจากระบบแล้ว');
    });

    panel.querySelectorAll('[data-my-del]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const vidId = (btn as HTMLElement).dataset.myDel!;
        try {
          await deleteOwnVideo(vidId, pub.uid);
          showToast('ลบวิดีโอของคุณแล้ว');
          await this.refreshFeed();
          await this.reloadAuthState();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'ลบวิดีโอไม่สำเร็จ');
        }
      });
    });

    panel.querySelectorAll('[data-my-play]').forEach((card) => {
      card.addEventListener('click', () => {
        const vidId = (card as HTMLElement).dataset.myPlay!;
        const v = this.myVideos.find((x) => x.id === vidId);
        if (v) this.jumpToVideoInFeed(v);
      });
    });
  }

  dispose(): void {
    this.authUnsubscribe?.();
    this.feedObserver?.disconnect();
  }
}
