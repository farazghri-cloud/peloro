import { LangCode } from '../types';
import { t } from '../i18n/translations';

export function formatTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatChatDate(ts: number, lang: LangCode): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const diffDays = Math.floor((stripTime(now) - stripTime(d)) / 86400000);
  if (diffDays === 0) return formatTime(ts);
  if (diffDays === 1) return t(lang, 'yesterday');
  if (diffDays < 7) {
    return d.toLocaleDateString(lang === 'fa' ? 'fa-IR' : 'en-US', { weekday: 'short' });
  }
  return d.toLocaleDateString(lang === 'fa' ? 'fa-IR' : 'en-US', { month: 'short', day: 'numeric' });
}

export function formatDateDivider(ts: number, lang: LangCode): string {
  const d = new Date(ts);
  const now = new Date();
  const diffDays = Math.floor((stripTime(now) - stripTime(d)) / 86400000);
  if (diffDays === 0) return t(lang, 'today');
  if (diffDays === 1) return t(lang, 'yesterday');
  return d.toLocaleDateString(lang === 'fa' ? 'fa-IR' : 'en-US', {
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function stripTime(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function formatLastSeen(
  lastSeen: number,
  isOnline: boolean,
  lang: LangCode,
  lastSeenHidden = false
): string {
  if (lastSeenHidden) return t(lang, 'lastSeenRecently');
  if (isOnline) return t(lang, 'online');
  if (!lastSeen) return t(lang, 'lastSeenRecently');
  const diffSec = Math.floor((Date.now() - lastSeen) / 1000);
  if (diffSec < 60) return t(lang, 'lastSeenRecently');
  return `${t(lang, 'lastSeenAt')} ${formatChatDate(lastSeen, lang)}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins % 60).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getInitials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}
