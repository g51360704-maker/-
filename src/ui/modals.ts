import { REPORT_REASONS } from '../constants';
import {
  createInitialUserProfile,
  registerWithEmail,
  signInWithEmail,
  signInWithGoogle,
  updateUserProfile,
} from '../services/authService';
import { auth } from '../services/firebase';
import {
  addComment,
  deleteComment,
  fetchComments,
  submitReport,
} from '../services/videoService';
import { VALIDATION, type AuthSession, type VideoComment, type VideoItem } from '../types';
import { escapeHtml, ICONS } from './icons';

let toastContainer: HTMLElement | null = null;

export function showToast(message: string, durationMs = 3200): void {
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'sv-toast-container';
    document.body.appendChild(toastContainer);
  }
  const el = document.createElement('div');
  el.className = 'sv-toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, durationMs);
}

export class ModalManager {
  private backdrop: HTMLElement;
  private sheet: HTMLElement;

  constructor() {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sv-modal-backdrop';
    this.sheet = document.createElement('div');
    this.sheet.className = 'sv-modal-sheet';
    this.backdrop.appendChild(this.sheet);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });
    document.body.appendChild(this.backdrop);
  }

  close(): void {
    this.backdrop.classList.remove('open');
    this.sheet.innerHTML = '';
  }

  private openWith(title: string, bodyHtml: string): HTMLElement {
    this.sheet.innerHTML = `
      <div class="sv-modal-header">
        <h3 class="sv-modal-title">${escapeHtml(title)}</h3>
        <button type="button" class="sv-pill-btn" data-close-modal aria-label="ปิดหน้าต่าง">
          ${ICONS.close}
        </button>
      </div>
      <div class="sv-modal-body">${bodyHtml}</div>
    `;
    this.sheet.querySelector('[data-close-modal]')?.addEventListener('click', () => this.close());
    this.backdrop.classList.add('open');
    return this.sheet.querySelector('.sv-modal-body') as HTMLElement;
  }

  openAuthModal(onSuccess: () => void): void {
    let mode: 'login' | 'register' = 'login';
    const render = () => {
      const body = this.openWith(
        mode === 'login' ? 'เข้าสู่ระบบ SMART VIDEO' : 'สมัครสมาชิก กูกูเก้า้กาโง่',
        `
          <div class="sv-card" style="text-align:center; background: linear-gradient(135deg, rgba(255,30,66,0.12), #111116);">
            <div style="display:flex; justify-content:center; margin-bottom:8px;">${ICONS.smartVideoLogo}</div>
            <div style="font-weight:800; font-size:15px;">SMART VIDEO · กูกูเก้า้กาโง่</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px; margin-bottom:12px;">
              เข้าสู่ระบบรวดเร็วด้วยบัญชี Google เพื่ออัปโหลด กดไลก์ คอมเมนต์ และบันทึกวิดีโอ
            </div>
            <button type="button" id="sv-google-btn" class="sv-btn-primary" style="width:100%;">
              เข้าสู่ระบบ / สมัครด้วย Google
            </button>
          </div>

          <div class="sv-tabs-inline" style="justify-content:center; margin-top:8px;">
            <button type="button" class="sv-chip-tab ${mode === 'login' ? 'active' : ''}" data-auth-mode="login">เข้าสู่ระบบอีเมล</button>
            <button type="button" class="sv-chip-tab ${mode === 'register' ? 'active' : ''}" data-auth-mode="register">สมัครด้วยอีเมล</button>
          </div>

          <form id="sv-auth-form">
            ${
              mode === 'register'
                ? `<div class="sv-field-group">
                     <label class="sv-field-label">ชื่อแสดงผล (Display Name)</label>
                     <input id="sv-auth-name" class="sv-input" maxlength="${VALIDATION.DISPLAY_NAME_MAX}" placeholder="เช่น สมชาย สายครีเอท" required />
                   </div>`
                : ''
            }
            <div class="sv-field-group">
              <label class="sv-field-label">อีเมล</label>
              <input id="sv-auth-email" type="email" class="sv-input" placeholder="you@example.com" required />
            </div>
            <div class="sv-field-group">
              <label class="sv-field-label">รหัสผ่าน</label>
              <input id="sv-auth-pass" type="password" class="sv-input" minlength="6" placeholder="อย่างน้อย 6 ตัวอักษร" required />
            </div>
            <div id="sv-auth-error" style="color:#ff6b81; font-size:12px; margin-bottom:10px; display:none;"></div>
            <button type="submit" id="sv-auth-submit" class="sv-btn-secondary" style="width:100%;">
              ${mode === 'login' ? 'เข้าสู่ระบบด้วยอีเมล' : 'สมัครสมาชิกด้วยอีเมล'}
            </button>
          </form>
        `
      );

      body.querySelectorAll('[data-auth-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          mode = (btn as HTMLElement).dataset.authMode as 'login' | 'register';
          render();
        });
      });

      const errEl = body.querySelector('#sv-auth-error') as HTMLElement;
      const googleBtn = body.querySelector('#sv-google-btn') as HTMLButtonElement;
      googleBtn.addEventListener('click', async () => {
        googleBtn.disabled = true;
        googleBtn.textContent = 'กำลังเชื่อมต่อ Google...';
        errEl.style.display = 'none';
        try {
          await signInWithGoogle();
          this.close();
          showToast('เข้าสู่ระบบสำเร็จ');
          onSuccess();
        } catch (err) {
          errEl.textContent = err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ';
          errEl.style.display = 'block';
          googleBtn.disabled = false;
          googleBtn.textContent = 'เข้าสู่ระบบ / สมัครด้วย Google';
        }
      });

      const form = body.querySelector('#sv-auth-form') as HTMLFormElement;
      const submitBtn = body.querySelector('#sv-auth-submit') as HTMLButtonElement;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.style.display = 'none';
        submitBtn.disabled = true;
        const email = (body.querySelector('#sv-auth-email') as HTMLInputElement).value;
        const pass = (body.querySelector('#sv-auth-pass') as HTMLInputElement).value;
        const nameInput = body.querySelector('#sv-auth-name') as HTMLInputElement | null;
        try {
          if (mode === 'login') {
            await signInWithEmail(email, pass);
          } else {
            await registerWithEmail(email, pass, nameInput?.value || 'Creator');
          }
          this.close();
          showToast('เข้าสู่ระบบสำเร็จ');
          onSuccess();
        } catch (err) {
          errEl.textContent = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการยืนยันตัวตน';
          errEl.style.display = 'block';
        } finally {
          submitBtn.disabled = false;
        }
      });
    };
    render();
  }

  openProfileEditorModal(session: AuthSession, isOnboarding: boolean, onSaved: () => void): void {
    const pub = session.publicProfile;
    const defaultUsername =
      pub?.username ||
      (session.email ? session.email.split('@')[0].replace(/[^a-zA-Z0-9_.]/g, '_') : `user_${(session.uid || '').slice(0, 6)}`);
    const defaultDisplay = pub?.displayName || auth.currentUser?.displayName || defaultUsername;

    const body = this.openWith(
      isOnboarding ? 'สร้างโปรไฟล์ของคุณ' : 'แก้ไขโปรไฟล์',
      `
        <form id="sv-profile-form">
          <div class="sv-field-group">
            <label class="sv-field-label">ชื่อผู้ใช้ (@username) *ภาษาอังกฤษ ตัวเลข _ หรือ . เท่านั้น</label>
            <input id="sv-prof-username" class="sv-input" minlength="${VALIDATION.USERNAME_MIN}" maxlength="${VALIDATION.USERNAME_MAX}" value="${escapeHtml(defaultUsername)}" required />
          </div>
          <div class="sv-field-group">
            <label class="sv-field-label">ชื่อแสดงผล (Display Name)</label>
            <input id="sv-prof-display" class="sv-input" maxlength="${VALIDATION.DISPLAY_NAME_MAX}" value="${escapeHtml(defaultDisplay)}" required />
          </div>
          <div class="sv-field-group">
            <label class="sv-field-label">คำแนะนำตัว (Bio)</label>
            <textarea id="sv-prof-bio" class="sv-textarea" rows="3" maxlength="${VALIDATION.BIO_MAX}" placeholder="เล่าเกี่ยวกับช่องของคุณ...">${escapeHtml(pub?.bio || '')}</textarea>
          </div>
          ${
            !isOnboarding
              ? `<div class="sv-field-group">
                   <label class="sv-field-label">ลิงก์รูปโปรไฟล์ (Avatar URL)</label>
                   <input id="sv-prof-avatar" class="sv-input" maxlength="${VALIDATION.AVATAR_URL_MAX}" value="${escapeHtml(pub?.avatarUrl || '')}" placeholder="https://..." />
                 </div>`
              : ''
          }
          <div id="sv-prof-err" style="color:#ff6b81; font-size:12px; margin-bottom:10px; display:none;"></div>
          <button type="submit" id="sv-prof-save" class="sv-btn-primary" style="width:100%;">
            ${isOnboarding ? 'สร้างโปรไฟล์และเริ่มใช้งาน' : 'บันทึกการเปลี่ยนแปลง'}
          </button>
        </form>
      `
    );

    const form = body.querySelector('#sv-profile-form') as HTMLFormElement;
    const errEl = body.querySelector('#sv-prof-err') as HTMLElement;
    const saveBtn = body.querySelector('#sv-prof-save') as HTMLButtonElement;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.style.display = 'none';
      saveBtn.disabled = true;
      const username = (body.querySelector('#sv-prof-username') as HTMLInputElement).value.trim();
      const displayName = (body.querySelector('#sv-prof-display') as HTMLInputElement).value.trim();
      const bio = (body.querySelector('#sv-prof-bio') as HTMLTextAreaElement).value.trim();
      const avatarInput = body.querySelector('#sv-prof-avatar') as HTMLInputElement | null;
      const avatarUrl = avatarInput?.value.trim() ?? pub?.avatarUrl ?? auth.currentUser?.photoURL ?? '';

      try {
        if (isOnboarding) {
          if (!auth.currentUser) throw new Error('กรุณาเข้าสู่ระบบก่อน');
          await createInitialUserProfile(auth.currentUser, { username, displayName, bio });
          showToast('สร้างโปรไฟล์สำเร็จ!');
        } else if (session.uid) {
          await updateUserProfile(session.uid, { username, displayName, bio, avatarUrl });
          showToast('อัปเดตโปรไฟล์เรียบร้อย');
        }
        this.close();
        onSaved();
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ';
        errEl.style.display = 'block';
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  openCommentsDrawer(
    video: VideoItem,
    session: AuthSession,
    onCountDelta: (delta: number) => void,
    onNeedAuth: () => void
  ): void {
    const body = this.openWith(
      `ความคิดเห็น (${video.commentsCount})`,
      `
        <div id="sv-comments-list" style="display:flex; flex-direction:column; gap:10px; min-height:140px; margin-bottom:14px;">
          <div style="color:var(--text-muted); font-size:13px; text-align:center; padding:24px 0;">กำลังโหลดความคิดเห็น...</div>
        </div>
        <form id="sv-comment-form" style="display:flex; gap:8px; padding-top:8px; border-top:1px solid var(--border-subtle);">
          <input id="sv-comment-input" class="sv-input" maxlength="${VALIDATION.COMMENT_MAX}" placeholder="${
            session.uid ? 'พิมพ์ความคิดเห็น...' : 'เข้าสู่ระบบเพื่อแสดงความคิดเห็น'
          }" />
          <button type="submit" id="sv-comment-send" class="sv-btn-primary" style="white-space:nowrap;">ส่ง</button>
        </form>
      `
    );

    const listEl = body.querySelector('#sv-comments-list') as HTMLElement;
    const renderList = (comments: VideoComment[]) => {
      if (comments.length === 0) {
        listEl.innerHTML = `<div style="color:var(--text-muted); font-size:13px; text-align:center; padding:24px 0;">ยังไม่มีความคิดเห็น เป็นคนแรกที่คอมเมนต์เลย!</div>`;
        return;
      }
      listEl.innerHTML = comments
        .map(
          (c) => `
          <div class="sv-card" style="margin-bottom:0; padding:10px 12px; display:flex; justify-content:space-between; gap:10px; align-items:flex-start;">
            <div>
              <div style="font-size:12px; font-weight:700; color:#ff6b81;">@${escapeHtml(c.authorUsername)}</div>
              <div style="font-size:13px; margin-top:3px; line-height:1.4;">${escapeHtml(c.text)}</div>
            </div>
            ${
              session.uid === c.authorId || session.isAdmin
                ? `<button type="button" class="sv-btn-danger" data-del-comment="${escapeHtml(c.id)}" style="padding:4px 8px;">ลบ</button>`
                : ''
            }
          </div>
        `
        )
        .join('');

      listEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const cid = (btn as HTMLElement).dataset.delComment!;
          try {
            await deleteComment(video.id, cid);
            onCountDelta(-1);
            await loadComments();
            showToast('ลบความคิดเห็นแล้ว');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'ลบไม่สำเร็จ');
          }
        });
      });
    };

    const loadComments = async () => {
      try {
        const items = await fetchComments(video.id);
        renderList(items);
      } catch (err) {
        listEl.innerHTML = `<div style="color:#ff6b81; font-size:13px; text-align:center; padding:18px 0;">โหลดความคิดเห็นไม่สำเร็จ: ${escapeHtml(
          err instanceof Error ? err.message : 'Error'
        )}</div>`;
      }
    };

    void loadComments();

    const form = body.querySelector('#sv-comment-form') as HTMLFormElement;
    const input = body.querySelector('#sv-comment-input') as HTMLInputElement;
    const sendBtn = body.querySelector('#sv-comment-send') as HTMLButtonElement;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!session.uid || !session.publicProfile) {
        this.close();
        onNeedAuth();
        return;
      }
      if (session.isSuspended) {
        showToast('บัญชีของคุณถูกระงับการใช้งานชั่วคราว');
        return;
      }
      const text = input.value.trim();
      if (!text) return;

      sendBtn.disabled = true;
      try {
        await addComment(video.id, session.publicProfile, text);
        input.value = '';
        onCountDelta(1);
        await loadComments();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'ส่งความคิดเห็นไม่สำเร็จ');
      } finally {
        sendBtn.disabled = false;
      }
    });
  }

  openReportModal(video: VideoItem, session: AuthSession, onNeedAuth: () => void): void {
    if (!session.uid) {
      onNeedAuth();
      return;
    }
    const body = this.openWith(
      'รายงานเนื้อหาที่ไม่เหมาะสม',
      `
        <form id="sv-report-form">
          <div style="font-size:12px; color:var(--text-muted); margin-bottom:10px;">
            วิดีโอ: <strong style="color:#fff;">${escapeHtml(video.title)}</strong>
          </div>
          <div class="sv-field-group">
            <label class="sv-field-label">เหตุผลในการรายงาน</label>
            <select id="sv-rep-reason" class="sv-select">
              ${REPORT_REASONS.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('')}
            </select>
          </div>
          <div class="sv-field-group">
            <label class="sv-field-label">รายละเอียดเพิ่มเติม</label>
            <textarea id="sv-rep-details" class="sv-textarea" rows="3" maxlength="${VALIDATION.REPORT_DETAILS_MAX}" placeholder="ระบุรายละเอียดเพื่อให้ Admin ตรวจสอบ..."></textarea>
          </div>
          <button type="submit" id="sv-rep-submit" class="sv-btn-primary" style="width:100%;">ส่งรายงานให้ Admin ตรวจสอบ</button>
        </form>
      `
    );

    const form = body.querySelector('#sv-report-form') as HTMLFormElement;
    const btn = body.querySelector('#sv-rep-submit') as HTMLButtonElement;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!session.uid) return;
      btn.disabled = true;
      try {
        const reason = (body.querySelector('#sv-rep-reason') as HTMLSelectElement).value;
        const details = (body.querySelector('#sv-rep-details') as HTMLTextAreaElement).value;
        await submitReport({
          reporterId: session.uid,
          targetType: 'video',
          targetId: video.id,
          targetOwnerId: video.authorId,
          reason,
          details,
        });
        this.close();
        showToast('ส่งรายงานเรียบร้อย ขอบคุณที่ช่วยดูแลชุมชน');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'ส่งรายงานไม่สำเร็จ');
        btn.disabled = false;
      }
    });
  }
}
