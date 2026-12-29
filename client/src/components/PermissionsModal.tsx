import React, { useState } from 'react';
import { Bell, Camera, CheckCircle2, Download, Mic, Share, Smartphone, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import {
  canPromptInstall,
  getNotificationPermission,
  isIosDevice,
  isStandalonePwa,
  requestMediaPermission,
  requestNotificationPermission,
  showPeloroNotification,
  subscribeToWebPush,
  triggerInstallPrompt,
} from '../lib/notifications';

export const PermissionsModal: React.FC = () => {
  const {
    showPermissionsModal,
    setShowPermissionsModal,
    setNotificationsEnabled,
    lang,
    showToast,
  } = useStore();

  const isFa = lang === 'fa';
  const [notifState, setNotifState] = useState(getNotificationPermission());
  const [micGranted, setMicGranted] = useState(false);
  const [camGranted, setCamGranted] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!showPermissionsModal) return null;

  const isIos = isIosDevice();
  const isStandalone = isStandalonePwa();

  const closeModal = () => {
    localStorage.setItem('peloro_permissions_prompted', '1');
    setShowPermissionsModal(false);
  };

  const handleGrantNotif = async () => {
    const res = await requestNotificationPermission();
    setNotifState(res);
    if (res === 'granted') {
      setNotificationsEnabled(true);
      await subscribeToWebPush();
      showPeloroNotification({
        title: 'Peloro',
        body: isFa ? 'اعلان‌های پس‌زمینه پلورو با موفقیت فعال شد!' : 'Peloro background notifications enabled!',
      });
    } else if (res === 'unsupported' && isIos && !isStandalone) {
      showToast(
        isFa
          ? 'در آیفون ابتدا سایت را به صفحه اصلی اضافه کنید (Add to Home Screen)'
          : 'On iPhone, add Peloro to your Home Screen first to enable notifications'
      );
    }
  };

  const handleGrantMic = async () => {
    const ok = await requestMediaPermission('audio');
    setMicGranted(ok);
    if (!ok) showToast(isFa ? 'دسترسی میکروفون رد شد یا HTTPS لازم است' : 'Microphone permission denied');
  };

  const handleGrantCam = async () => {
    const ok = await requestMediaPermission('video');
    setCamGranted(ok);
    if (!ok) showToast(isFa ? 'دسترسی دوربین رد شد یا HTTPS لازم است' : 'Camera permission denied');
  };

  const handleGrantAll = async () => {
    setBusy(true);
    try {
      const n = await requestNotificationPermission();
      setNotifState(n);
      if (n === 'granted') {
        setNotificationsEnabled(true);
        await subscribeToWebPush();
      }

      const mediaOk = await requestMediaPermission('both');
      if (mediaOk) {
        setMicGranted(true);
        setCamGranted(true);
      } else {
        const micOk = await requestMediaPermission('audio');
        setMicGranted(micOk);
      }
      showToast(isFa ? 'دسترسی‌ها بررسی و فعال شدند' : 'Permissions updated');
      closeModal();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeModal}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isFa ? 'فعال‌سازی اعلان‌ها و دسترسی‌ها' : 'Enable Notifications & Permissions'}</span>
          <button className="icon-btn" onClick={closeModal}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            {isFa
              ? 'برای دریافت نوتیفیکیشن پیام‌ها و تماس‌ها، ضبط ویس، ویدیو مسیج و تماس صوتی و تصویری، دسترسی‌های زیر را فعال کنید:'
              : 'Enable these permissions for instant message & call notifications, voice notes, video notes, and calls:'}
          </p>

          {/* Notification Row */}
          <div
            style={{
              background: 'var(--bg-surface)',
              borderRadius: 12,
              padding: '11px 13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Bell size={20} color="#3390ec" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{isFa ? 'نوتیفیکیشن (اعلان‌ها)' : 'Notifications'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isFa ? 'اطلاع‌رسانی پیام جدید و تماس ورودی' : 'New messages & incoming calls'}
                </div>
              </div>
            </div>
            {notifState === 'granted' ? (
              <CheckCircle2 size={22} color="#4dcd5e" />
            ) : (
              <button className="btn-secondary" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={handleGrantNotif}>
                {isFa ? 'فعال‌سازی' : 'Allow'}
              </button>
            )}
          </div>

          {/* Microphone Row */}
          <div
            style={{
              background: 'var(--bg-surface)',
              borderRadius: 12,
              padding: '11px 13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Mic size={20} color="#4dcd5e" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{isFa ? 'میکروفون' : 'Microphone'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isFa ? 'برای ویس و تماس صوتی' : 'For voice messages & calls'}
                </div>
              </div>
            </div>
            {micGranted ? (
              <CheckCircle2 size={22} color="#4dcd5e" />
            ) : (
              <button className="btn-secondary" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={handleGrantMic}>
                {isFa ? 'اجازه' : 'Allow'}
              </button>
            )}
          </div>

          {/* Camera Row */}
          <div
            style={{
              background: 'var(--bg-surface)',
              borderRadius: 12,
              padding: '11px 13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Camera size={20} color="#a695e7" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{isFa ? 'دوربین' : 'Camera'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isFa ? 'برای ویدیو مسیج و تماس تصویری' : 'For video notes & video calls'}
                </div>
              </div>
            </div>
            {camGranted ? (
              <CheckCircle2 size={22} color="#4dcd5e" />
            ) : (
              <button className="btn-secondary" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={handleGrantCam}>
                {isFa ? 'اجازه' : 'Allow'}
              </button>
            )}
          </div>

          {/* iPhone Add to Home Screen Guide */}
          {isIos && !isStandalone && (
            <div
              style={{
                background: 'rgba(51, 144, 236, 0.12)',
                border: '1px solid rgba(51, 144, 236, 0.35)',
                borderRadius: 12,
                padding: 12,
                fontSize: 12.5,
                lineHeight: 1.65,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-bright)' }}>
                <Smartphone size={16} />
                {isFa ? 'نصب اپلیکیشن روی آیفون (Add to Home Screen)' : 'Install Peloro on iPhone'}
              </div>
              {isFa ? (
                <div>
                  ۱. در نوار پایین سافاری روی دکمه <strong>Share</strong> (<Share size={13} style={{ verticalAlign: 'middle' }} />) بزنید.
                  <br />
                  ۲. گزینه <strong>Add to Home Screen</strong> (افزودن به صفحه اصلی) را انتخاب کنید.
                  <br />
                  ۳. اپ Peloro را از صفحه اصلی باز کنید تا تمام‌صفحه و همراه با نوتیفیکیشن کار کند!
                </div>
              ) : (
                <div>
                  1. Tap the <strong>Share</strong> (<Share size={13} style={{ verticalAlign: 'middle' }} />) button in Safari.
                  <br />
                  2. Tap <strong>Add to Home Screen</strong>.
                  <br />
                  3. Open Peloro from your Home Screen for full-screen mode & iOS notifications!
                </div>
              )}
            </div>
          )}

          {canPromptInstall() && !isStandalone && (
            <button
              className="btn-secondary"
              onClick={async () => {
                await triggerInstallPrompt();
              }}
            >
              <Download size={16} />
              {isFa ? 'نصب اپلیکیشن Peloro روی دستگاه' : 'Install Peloro App'}
            </button>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button className="btn-primary" style={{ flex: 1 }} disabled={busy} onClick={handleGrantAll}>
              {busy ? '...' : isFa ? 'فعال‌سازی همه دسترسی‌ها' : 'Allow All Permissions'}
            </button>
            <button className="btn-secondary" onClick={closeModal}>
              {isFa ? 'بعداً' : 'Later'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const IosInstallBanner: React.FC = () => {
  const { lang } = useStore();
  const isFa = lang === 'fa';
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem('peloro_ios_banner_dismissed') === '1'
  );

  if (dismissed || !isIosDevice() || isStandalonePwa()) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 'calc(14px + env(safe-area-inset-bottom))',
        left: 12,
        right: 12,
        maxWidth: 440,
        margin: '0 auto',
        background: 'var(--bg-modal)',
        border: '1px solid var(--accent-bright)',
        borderRadius: 16,
        padding: '12px 14px',
        boxShadow: 'var(--shadow)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        zIndex: 400,
      }}
    >
      <img src="/apple-touch-icon.png" alt="Peloro" style={{ width: 42, height: 42, borderRadius: 10, flexShrink: 0 }} />
      <div style={{ flex: 1, fontSize: 12.5, lineHeight: 1.5 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
          {isFa ? 'نصب Peloro روی صفحه اصلی آیفون' : 'Add Peloro to Home Screen'}
        </div>
        <div style={{ color: 'var(--text-secondary)' }}>
          {isFa ? (
            <>
              دکمه <Share size={12} style={{ verticalAlign: 'middle' }} /> را بزنید و <strong>Add to Home Screen</strong> را انتخاب کنید.
            </>
          ) : (
            <>
              Tap <Share size={12} style={{ verticalAlign: 'middle' }} /> then <strong>Add to Home Screen</strong>.
            </>
          )}
        </div>
      </div>
      <button
        className="icon-btn"
        onClick={() => {
          localStorage.setItem('peloro_ios_banner_dismissed', '1');
          setDismissed(true);
        }}
      >
        <X size={18} />
      </button>
    </div>
  );
};
