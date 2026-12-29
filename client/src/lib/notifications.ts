let swRegistration: ServiceWorkerRegistration | null = null;
let deferredInstallPrompt: any = null;

export function initPwaAndServiceWorker() {
  window.addEventListener('beforeinstallprompt', (e: any) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        swRegistration = reg;
      })
      .catch(() => {});
  }
}

export function canPromptInstall(): boolean {
  return Boolean(deferredInstallPrompt);
}

export async function triggerInstallPrompt(): Promise<boolean> {
  if (!deferredInstallPrompt) return false;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferredInstallPrompt = null;
  return choice?.outcome === 'accepted';
}

export function isIosDevice(): boolean {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as any).standalone)
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function requestMediaPermission(kind: 'audio' | 'video' | 'both'): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: kind === 'audio' || kind === 'both',
      video: kind === 'video' || kind === 'both',
    });
    stream.getTracks().forEach((tr) => tr.stop());
    return true;
  } catch {
    return false;
  }
}

export async function showPeloroNotification(opts: {
  title: string;
  body: string;
  chatId?: string;
  tag?: string;
  requireInteraction?: boolean;
  onClick?: () => void;
}) {
  if (getNotificationPermission() !== 'granted') return;

  const options: NotificationOptions = {
    body: opts.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: opts.tag || (opts.chatId ? `peloro-chat-${opts.chatId}` : 'peloro-general'),
    requireInteraction: opts.requireInteraction || false,
    data: { chatId: opts.chatId || '' },
  };

  // Prefer ServiceWorker notification (works on iOS 16.4+ PWA & Android & Desktop)
  if (swRegistration && swRegistration.showNotification) {
    try {
      await swRegistration.showNotification(opts.title, options);
      return;
    } catch {
      // fall through
    }
  }

  try {
    const n = new Notification(opts.title, options);
    n.onclick = () => {
      window.focus();
      n.close();
      opts.onClick?.();
    };
  } catch {
    // ignore
  }
}
