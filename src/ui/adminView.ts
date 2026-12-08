import {
  adminDeleteVideo,
  adminResolveReport,
  adminSetVideoStatus,
  adminSuspendUser,
  adminToggleUserAdminRole,
  fetchAdminDashboardStats,
  fetchAllUsersAdmin,
  fetchAllVideosAdmin,
  fetchReportsAdmin,
} from '../services/adminService';
import type {
  AdminDashboardStats,
  AdminUserRecord,
  AuthSession,
  ReportItem,
  VideoItem,
} from '../types';
import { escapeHtml, ICONS } from './icons';
import { showToast } from './modals';

export class AdminConsoleModal {
  private backdrop: HTMLElement;
  private sheet: HTMLElement;
  private activeSubTab: 'videos' | 'users' | 'reports' = 'videos';
  private stats: AdminDashboardStats | null = null;
  private videos: VideoItem[] = [];
  private users: AdminUserRecord[] = [];
  private reports: ReportItem[] = [];
  private loading = false;
  private errorMessage: string | null = null;
  private onDataChanged: () => void;

  constructor(onDataChanged: () => void) {
    this.onDataChanged = onDataChanged;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sv-modal-backdrop';
    this.sheet = document.createElement('div');
    this.sheet.className = 'sv-modal-sheet';
    this.sheet.style.maxWidth = '720px';
    this.sheet.style.maxHeight = '92vh';
    this.backdrop.appendChild(this.sheet);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    document.body.appendChild(this.backdrop);
  }

  close(): void {
    this.backdrop.classList.remove('open');
  }

  async open(session: AuthSession): Promise<void> {
    if (!session.isAdmin || !session.uid) {
      showToast('ไม่มีสิทธิ์เข้าถึง: เฉพาะผู้ดูแลระบบ (Admin) ที่ยืนยันตัวตนแล้วเท่านั้น');
      return;
    }
    this.backdrop.classList.add('open');
    await this.reload(session);
  }

  private async reload(session: AuthSession): Promise<void> {
    this.loading = true;
    this.errorMessage = null;
    this.render(session);

    try {
      const [stats, videos, users, reports] = await Promise.all([
        fetchAdminDashboardStats(),
        fetchAllVideosAdmin(),
        fetchAllUsersAdmin(),
        fetchReportsAdmin(),
      ]);
      this.stats = stats;
      this.videos = videos;
      this.users = users;
      this.reports = reports;
    } catch (err) {
      this.errorMessage =
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูล Admin จากระบบหลังบ้านได้';
    } finally {
      this.loading = false;
      this.render(session);
    }
  }

  private render(session: AuthSession): void {
    const s = this.stats;
    this.sheet.innerHTML = `
      <div class="sv-modal-header">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="color:var(--crimson); display:flex;">${ICONS.shield}</span>
          <div>
            <h3 class="sv-modal-title">Admin Control Center</h3>
            <div style="font-size:11px; color:var(--text-muted);">ตรวจสอบสิทธิ์หลังบ้านผ่าน Firestore Security Rules · ${escapeHtml(
              session.email || ''
            )}</div>
          </div>
        </div>
        <button type="button" class="sv-pill-btn" id="sv-admin-close">${ICONS.close}</button>
      </div>

      <div class="sv-modal-body">
        ${
          this.errorMessage
            ? `<div class="sv-card" style="border-color:var(--crimson); color:#ff6b81; font-size:13px;">${escapeHtml(
                this.errorMessage
              )}</div>`
            : ''
        }

        <div class="sv-admin-kpis">
          <div class="sv-kpi-box">
            <div class="sv-kpi-val">${s ? s.totalUsers : '—'}</div>
            <div class="sv-kpi-label">สมาชิกทั้งหมด</div>
          </div>
          <div class="sv-kpi-box">
            <div class="sv-kpi-val">${s ? s.totalVideos : '—'}</div>
            <div class="sv-kpi-label">วิดีโอทั้งหมด</div>
          </div>
          <div class="sv-kpi-box">
            <div class="sv-kpi-val">${s ? s.activeVideos : '—'}</div>
            <div class="sv-kpi-label">วิดีโอที่เผยแพร่อยู่</div>
          </div>
          <div class="sv-kpi-box">
            <div class="sv-kpi-val">${s ? s.pendingReports : '—'}</div>
            <div class="sv-kpi-label">รายงานรอตรวจสอบ</div>
          </div>
        </div>

        <div class="sv-tabs-inline">
          <button type="button" class="sv-chip-tab ${this.activeSubTab === 'videos' ? 'active' : ''}" data-admin-tab="videos">จัดการวิดีโอ (${this.videos.length})</button>
          <button type="button" class="sv-chip-tab ${this.activeSubTab === 'users' ? 'active' : ''}" data-admin-tab="users">จัดการสมาชิก (${this.users.length})</button>
          <button type="button" class="sv-chip-tab ${this.activeSubTab === 'reports' ? 'active' : ''}" data-admin-tab="reports">รายงานเนื้อหา (${this.reports.length})</button>
          <button type="button" class="sv-chip-tab" id="sv-admin-refresh">รีเฟรช</button>
        </div>

        ${
          this.loading
            ? `<div style="text-align:center; padding:32px 0; color:var(--text-muted);">กำลังโหลดข้อมูลระบบหลังบ้าน...</div>`
            : this.renderSubTabContent(session)
        }
      </div>
    `;

    this.sheet.querySelector('#sv-admin-close')?.addEventListener('click', () => this.close());
    this.sheet.querySelector('#sv-admin-refresh')?.addEventListener('click', () => void this.reload(session));
    this.sheet.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeSubTab = (btn as HTMLElement).dataset.adminTab as 'videos' | 'users' | 'reports';
        this.render(session);
      });
    });

    this.bindActions(session);
  }

  private renderSubTabContent(session: AuthSession): string {
    if (this.activeSubTab === 'videos') {
      if (this.videos.length === 0) {
        return `<div class="sv-card" style="text-align:center; color:var(--text-muted);">ยังไม่มีวิดีโอในระบบ</div>`;
      }
      return this.videos
        .map(
          (v) => `
          <div class="sv-card" style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; justify-content:space-between; gap:10px; align-items:flex-start;">
              <div>
                <div style="font-weight:700; font-size:14px;">${escapeHtml(v.title)}</div>
                <div style="font-size:12px; color:var(--text-muted);">
                  โดย @${escapeHtml(v.authorUsername)} · ${v.likesCount} ไลก์ · ${v.commentsCount} คอมเมนต์ · Provider: ${escapeHtml(v.storageProvider)}
                </div>
              </div>
              <span class="sv-badge ${
                v.status === 'active'
                  ? 'sv-badge-green'
                  : v.status === 'flagged'
                    ? 'sv-badge-amber'
                    : 'sv-badge-red'
              }">${escapeHtml(v.status)}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">
              ${
                v.status !== 'active'
                  ? `<button type="button" class="sv-btn-secondary" data-vid-status="${escapeHtml(v.id)}" data-next="active">กู้คืน (Active)</button>`
                  : `<button type="button" class="sv-btn-secondary" data-vid-status="${escapeHtml(v.id)}" data-next="flagged">ปักธง (Flag)</button>`
              }
              <button type="button" class="sv-btn-danger" data-vid-delete="${escapeHtml(v.id)}">ลบวิดีโอถาวร</button>
            </div>
          </div>
        `
        )
        .join('');
    }

    if (this.activeSubTab === 'users') {
      if (this.users.length === 0) {
        return `<div class="sv-card" style="text-align:center; color:var(--text-muted);">ยังไม่มีสมาชิกในระบบ</div>`;
      }
      return this.users
        .map((rec) => {
          const pub = rec.publicProfile;
          const priv = rec.privateProfile;
          const isSuspended = pub.status === 'suspended' || priv?.status === 'suspended';
          const isTargetAdmin = priv?.role === 'admin' || rec.hasAdminDoc;
          const isSelf = pub.uid === session.uid;
          return `
            <div class="sv-card" style="display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                  <div style="font-weight:700; font-size:14px;">
                    ${escapeHtml(pub.displayName)} <span style="color:var(--crimson);">@${escapeHtml(pub.username)}</span>
                  </div>
                  <div style="font-size:12px; color:var(--text-muted);">
                    ${escapeHtml(priv?.email || 'ไม่มีอีเมล')} · วิดีโอ ${pub.videosCount} · ผู้ติดตาม ${pub.followersCount}
                  </div>
                  ${
                    isSuspended && priv?.suspendedReason
                      ? `<div style="font-size:12px; color:#ff6b81; margin-top:4px;">เหตุผลที่ระงับ: ${escapeHtml(priv.suspendedReason)}</div>`
                      : ''
                  }
                </div>
                <div style="display:flex; gap:6px;">
                  <span class="sv-badge ${isTargetAdmin ? 'sv-badge-red' : 'sv-badge-green'}">${
                    isTargetAdmin ? 'ADMIN' : 'USER'
                  }</span>
                  <span class="sv-badge ${isSuspended ? 'sv-badge-red' : 'sv-badge-green'}">${
                    isSuspended ? 'SUSPENDED' : 'ACTIVE'
                  }</span>
                </div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                ${
                  !isSelf
                    ? `<button type="button" class="${isSuspended ? 'sv-btn-secondary' : 'sv-btn-danger'}" data-toggle-suspend="${escapeHtml(
                        pub.uid
                      )}" data-suspend="${isSuspended ? '0' : '1'}">
                        ${isSuspended ? 'ปลดระงับบัญชี' : 'ระงับบัญชี'}
                      </button>
                      <button type="button" class="sv-btn-secondary" data-toggle-role="${escapeHtml(
                        pub.uid
                      )}" data-email="${escapeHtml(priv?.email || '')}" data-make-admin="${isTargetAdmin ? '0' : '1'}">
                        ${isTargetAdmin ? 'ถอดสิทธิ์ Admin' : 'ตั้งเป็น Admin'}
                      </button>`
                    : `<span style="font-size:11px; color:var(--text-muted);">บัญชีของคุณ (กำลังใช้งาน)</span>`
                }
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Reports Tab
    if (this.reports.length === 0) {
      return `<div class="sv-card" style="text-align:center; color:var(--text-muted);">ยังไม่มีรายงานเนื้อหา</div>`;
    }
    return this.reports
      .map(
        (r) => `
        <div class="sv-card" style="display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div style="font-weight:700; font-size:14px;">[${escapeHtml(r.targetType.toUpperCase())}] ${escapeHtml(r.reason)}</div>
              <div style="font-size:12px; color:var(--text-muted);">Target ID: ${escapeHtml(r.targetId)} · ผู้รายงาน: ${escapeHtml(r.reporterId)}</div>
              ${r.details ? `<div style="font-size:13px; margin-top:4px;">${escapeHtml(r.details)}</div>` : ''}
              ${
                r.resolutionNote
                  ? `<div style="font-size:12px; color:#4ade80; margin-top:4px;">บันทึก Admin: ${escapeHtml(r.resolutionNote)}</div>`
                  : ''
              }
            </div>
            <span class="sv-badge ${
              r.status === 'pending'
                ? 'sv-badge-amber'
                : r.status === 'resolved'
                  ? 'sv-badge-green'
                  : 'sv-badge-red'
            }">${escapeHtml(r.status)}</span>
          </div>
          ${
            r.status === 'pending' || r.status === 'reviewed'
              ? `<div style="display:flex; flex-wrap:wrap; gap:8px;">
                   <button type="button" class="sv-btn-primary" style="padding:7px 12px; font-size:12px;" data-resolve-report="${escapeHtml(
                     r.id
                   )}" data-status="resolved" data-video-id="${escapeHtml(r.targetId)}" data-target-type="${escapeHtml(r.targetType)}">ลบเนื้อหา & ปิดเคส</button>
                   <button type="button" class="sv-btn-secondary" data-resolve-report="${escapeHtml(
                     r.id
                   )}" data-status="dismissed">ยกฟ้อง (Dismiss)</button>
                 </div>`
              : ''
          }
        </div>
      `
      )
      .join('');
  }

  private bindActions(session: AuthSession): void {
    this.sheet.querySelectorAll('[data-vid-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLButtonElement;
        const vid = el.dataset.vidStatus!;
        const next = el.dataset.next as 'active' | 'flagged';
        el.disabled = true;
        try {
          await adminSetVideoStatus(vid, next);
          showToast(`อัปเดตสถานะวิดีโอเป็น ${next}`);
          this.onDataChanged();
          await this.reload(session);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'อัปเดตไม่สำเร็จ');
          el.disabled = false;
        }
      });
    });

    this.sheet.querySelectorAll('[data-vid-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLButtonElement;
        const vid = el.dataset.vidDelete!;
        el.disabled = true;
        try {
          await adminDeleteVideo(vid);
          showToast('ลบวิดีโอถาวรสำเร็จ');
          this.onDataChanged();
          await this.reload(session);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'ลบวิดีโอไม่สำเร็จ');
          el.disabled = false;
        }
      });
    });

    this.sheet.querySelectorAll('[data-toggle-suspend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLButtonElement;
        const targetUid = el.dataset.toggleSuspend!;
        const suspend = el.dataset.suspend === '1';
        el.disabled = true;
        try {
          await adminSuspendUser(
            targetUid,
            suspend,
            suspend ? 'ระงับโดยผู้ดูแลระบบเนื่องจากละเมิดกฎชุมชน' : ''
          );
          showToast(suspend ? 'ระงับบัญชีผู้ใช้แล้ว' : 'ปลดระงับบัญชีแล้ว');
          await this.reload(session);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'ดำเนินการไม่สำเร็จ');
          el.disabled = false;
        }
      });
    });

    this.sheet.querySelectorAll('[data-toggle-role]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLButtonElement;
        const targetUid = el.dataset.toggleRole!;
        const email = el.dataset.email || '';
        const makeAdmin = el.dataset.makeAdmin === '1';
        if (!session.uid) return;
        el.disabled = true;
        try {
          await adminToggleUserAdminRole(targetUid, email, makeAdmin, session.uid);
          showToast(makeAdmin ? 'มอบสิทธิ์ Admin สำเร็จ' : 'ถอดสิทธิ์ Admin แล้ว');
          await this.reload(session);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'เปลี่ยนสิทธิ์ไม่สำเร็จ');
          el.disabled = false;
        }
      });
    });

    this.sheet.querySelectorAll('[data-resolve-report]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLButtonElement;
        const reportId = el.dataset.resolveReport!;
        const status = el.dataset.status as 'resolved' | 'dismissed';
        const targetType = el.dataset.targetType;
        const videoId = el.dataset.videoId;
        if (!session.uid) return;
        el.disabled = true;
        try {
          if (status === 'resolved' && targetType === 'video' && videoId) {
            await adminSetVideoStatus(videoId, 'removed');
          }
          await adminResolveReport(
            reportId,
            status,
            status === 'resolved' ? 'ดำเนินการนำเนื้อหาออกแล้ว' : 'เนื้อหาไม่ขัดต่อกฎชุมชน',
            session.uid
          );
          showToast('อัปเดตรายงานเรียบร้อย');
          this.onDataChanged();
          await this.reload(session);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'อัปเดตรายงานไม่สำเร็จ');
          el.disabled = false;
        }
      });
    });
  }
}
