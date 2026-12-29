import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Forward,
  MapPin,
  Phone,
  PhoneMissed,
  Pin,
  Reply,
  Trash2,
  Video,
} from 'lucide-react';
import { Chat, Message } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { formatDuration, formatFileSize, formatTime } from '../lib/format';
import { QUICK_REACTIONS } from '../lib/stickers';
import { Avatar } from './Avatar';
import { VoicePlayer } from './VoicePlayer';
import { VideoNotePlayer } from './VideoNotePlayer';
import { MediaCard } from './MediaCard';
import { api } from '../lib/api';

interface MessageBubbleProps {
  message: Message;
  chat: Chat;
  highlighted?: boolean;
  onJumpTo: (id: string) => void;
  onRedial?: (type: 'voice' | 'video') => void;
}

const SpoilerSpan: React.FC<{ text: string }> = ({ text }) => {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      className={`msg-spoiler ${revealed ? 'revealed' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        setRevealed(true);
      }}
    >
      {text}
    </span>
  );
};

function renderFormattedText(text: string): React.ReactNode[] {
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|`[^`]+`|\|\|[^|]+\|\||https?:\/\/[^\s]+)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(<del key={key++}>{token.slice(2, -2)}</del>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('||') && token.endsWith('||')) {
      parts.push(<SpoilerSpan key={key++} text={token.slice(2, -2)} />);
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      parts.push(
        <a key={key++} href={token} target="_blank" rel="noopener noreferrer">
          {token}
        </a>
      );
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  chat,
  highlighted,
  onJumpTo,
  onRedial,
}) => {
  const {
    user,
    lang,
    setReplyTo,
    setEditingMessage,
    setForwardMessage,
    setLightboxUrl,
    showToast,
  } = useStore();

  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest('button, a, img, video, audio, input, .video-note-wrap, .voice-wave, .msg-reply-box, .msg-spoiler, .reaction-pill, .tg-media-placeholder, .tg-media-save-btn')
    );
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
      touchStartRef.current = null;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    if (Date.now() - start.time > 600) return;
    if (isInteractiveTarget(e.target)) return;
    setMenuPos({ x: start.x, y: start.y });
  };

  if (message.type === 'system') {
    return <div className="system-msg">{message.content}</div>;
  }

  const isMine = message.senderId === user?.id;
  const isTransparent = message.type === 'sticker' || message.type === 'video_note';

  const handleReact = async (emoji: string) => {
    setMenuPos(null);
    try {
      await api.post(`/api/messages/${message.id}/react`, { emoji });
    } catch {
      // ignore
    }
  };

  const handlePin = async () => {
    setMenuPos(null);
    try {
      await api.post(`/api/messages/${message.id}/pin`);
    } catch {
      // ignore
    }
  };

  const handleDelete = async (forEveryone: boolean) => {
    setMenuPos(null);
    try {
      await api.delete(`/api/messages/${message.id}?forEveryone=${forEveryone}`);
    } catch {
      // ignore
    }
  };

  const handleVote = async (optionId: string) => {
    if (!message.poll) return;
    let nextIds: string[];
    if (message.poll.allowsMultiple) {
      const has = message.poll.myVotes.includes(optionId);
      nextIds = has
        ? message.poll.myVotes.filter((id) => id !== optionId)
        : [...message.poll.myVotes, optionId];
    } else {
      nextIds = message.poll.myVotes.includes(optionId) ? [] : [optionId];
    }
    try {
      await api.post(`/api/polls/${message.poll.id}/vote`, { optionIds: nextIds });
    } catch {
      // ignore
    }
  };

  const handleCopy = () => {
    setMenuPos(null);
    if (message.content) {
      navigator.clipboard?.writeText(message.content);
      showToast(t(lang, 'copied'));
    }
  };

  const renderCallBubble = () => {
    const meta = message.metadata || {};
    const isVideo = meta.callType === 'video';
    const isMissed = meta.status === 'missed' || meta.status === 'rejected' || meta.status === 'busy';
    const label =
      meta.status === 'missed'
        ? t(lang, 'missedCall')
        : meta.status === 'rejected'
          ? t(lang, 'rejectedCall')
          : meta.status === 'busy'
            ? t(lang, 'busyCall')
            : isMine
              ? t(lang, 'outgoingCall')
              : t(lang, 'incomingCall');

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 165, padding: '2px 2px' }}>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            background: isMissed ? 'rgba(229,57,53,0.18)' : 'rgba(77,205,94,0.18)',
            color: isMissed ? '#ff6b6b' : '#4dcd5e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {isMissed ? <PhoneMissed size={18} /> : isVideo ? <Video size={18} /> : <Phone size={18} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.3 }}>{label}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 1 }}>
            {meta.durationSeconds > 0 ? formatDuration(meta.durationSeconds) : isVideo ? t(lang, 'videoCall') : t(lang, 'voiceCall')}
          </div>
        </div>
        {onRedial && chat.type === 'private' && (
          <button
            className="icon-btn accent"
            style={{ width: 34, height: 34 }}
            onClick={() => onRedial(isVideo ? 'video' : 'voice')}
            title={isVideo ? t(lang, 'videoCall') : t(lang, 'voiceCall')}
          >
            {isVideo ? <Video size={17} /> : <Phone size={17} />}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <div
        id={`msg-${message.id}`}
        className={`msg-row ${isMine ? 'out' : 'in'} ${highlighted ? 'highlight' : ''}`}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuPos({ x: e.clientX, y: e.clientY });
        }}
      >
        {!isMine && chat.type === 'group' && message.sender && (
          <Avatar
            name={message.sender.displayName}
            url={message.sender.avatarUrl}
            color={message.sender.avatarColor}
            size={34}
          />
        )}

        {isMine && (
          <div className="msg-hover-bar">
            {QUICK_REACTIONS.slice(0, 4).map((em) => (
              <button key={em} onClick={() => handleReact(em)} style={{ padding: '2px 4px', fontSize: 15 }}>
                {em}
              </button>
            ))}
            <button onClick={() => setReplyTo(message)} style={{ padding: 4 }} title={t(lang, 'reply')}>
              <Reply size={15} />
            </button>
          </div>
        )}

        <div
          className={`msg-bubble ${isTransparent ? 'transparent-bubble' : ''}`}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {!isMine && chat.type === 'group' && message.sender && !isTransparent && (
            <div className="msg-sender-name" style={{ color: message.sender.avatarColor }}>
              {message.sender.displayName}
            </div>
          )}

          {message.forwardSenderName && !isTransparent && (
            <div className="msg-forwarded">
              <Forward size={13} />
              <span>
                {t(lang, 'forwardedFrom')} <strong>{message.forwardSenderName}</strong>
              </span>
            </div>
          )}

          {message.replyTo && !isTransparent && (
            <div className="msg-reply-box" onClick={() => onJumpTo(message.replyTo!.id)}>
              <div style={{ fontWeight: 600, color: 'var(--accent-bright)' }}>{message.replyTo.senderName}</div>
              <div
                style={{
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: 280,
                }}
              >
                {message.replyTo.content || message.replyTo.mediaName || message.replyTo.type}
              </div>
            </div>
          )}

          {/* Media & Body by Type */}
          {message.type === 'image' && message.mediaUrl && (
            <div style={{ marginBottom: message.content ? 6 : 0 }}>
              <MediaCard
                messageId={message.id}
                type="image"
                src={message.mediaUrl}
                fileName={message.mediaName}
                fileSize={message.mediaSize}
                isMine={isMine}
                onOpenLightbox={(url) => setLightboxUrl(url)}
              />
            </div>
          )}

          {message.type === 'video' && message.mediaUrl && (
            <div style={{ marginBottom: message.content ? 6 : 0 }}>
              <MediaCard
                messageId={message.id}
                type="video"
                src={message.mediaUrl}
                fileName={message.mediaName}
                fileSize={message.mediaSize}
                isMine={isMine}
              />
            </div>
          )}

          {message.type === 'voice' && message.mediaUrl && (
            <VoicePlayer
              src={message.mediaUrl}
              duration={message.mediaDuration}
              waveform={message.mediaWaveform}
            />
          )}

          {message.type === 'audio' && message.mediaUrl && (
            <div style={{ minWidth: 230 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{message.mediaName || 'Audio'}</div>
              <audio src={message.mediaUrl} controls style={{ width: '100%', height: 36 }} />
            </div>
          )}

          {message.type === 'video_note' && message.mediaUrl && (
            <VideoNotePlayer src={message.mediaUrl} duration={message.mediaDuration} />
          )}

          {message.type === 'file' && message.mediaUrl && (
            <a
              href={message.mediaUrl}
              download={message.mediaName || 'file'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                textDecoration: 'none',
                color: 'inherit',
                minWidth: 210,
                padding: '4px 2px',
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'var(--accent-bright)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <FileText size={22} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 13.5,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {message.mediaName || t(lang, 'file')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {formatFileSize(message.mediaSize)}
                </div>
              </div>
              <Download size={18} color="var(--accent-bright)" />
            </a>
          )}

          {message.type === 'sticker' && (
            <div
              style={{
                width: 146,
                height: 146,
                borderRadius: 28,
                background: message.metadata?.bg || 'linear-gradient(135deg,#37aee2,#1e96c8)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
                userSelect: 'none',
              }}
            >
              <span style={{ fontSize: 64, lineHeight: 1 }}>{message.metadata?.emoji || message.content || '✨'}</span>
              {message.metadata?.label && (
                <span
                  style={{
                    marginTop: 6,
                    fontSize: 13,
                    fontWeight: 700,
                    color: message.metadata?.accent || '#fff',
                  }}
                >
                  {message.metadata.label}
                </span>
              )}
            </div>
          )}

          {message.type === 'poll' && message.poll && (
            <div style={{ minWidth: 250 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{message.poll.question}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
                {message.poll.isQuiz ? 'Quiz' : message.poll.isAnonymous ? t(lang, 'anonymousVoting') : t(lang, 'poll')}
                {' • '}
                {message.poll.totalVoters} {t(lang, 'votes')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {message.poll.options.map((opt) => {
                  const voted = message.poll!.myVotes.includes(opt.id);
                  const hasVotedAny = message.poll!.myVotes.length > 0;
                  const isCorrect = message.poll!.isQuiz && message.poll!.correctOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleVote(opt.id)}
                      style={{
                        position: 'relative',
                        textAlign: 'start',
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'rgba(127,145,164,0.14)',
                        border: voted ? '1.5px solid var(--accent-bright)' : '1px solid transparent',
                        overflow: 'hidden',
                      }}
                    >
                      {hasVotedAny && (
                        <div
                          style={{
                            position: 'absolute',
                            insetBlock: 0,
                            insetInlineStart: 0,
                            width: `${opt.percentage}%`,
                            background: isCorrect ? 'rgba(77,205,94,0.28)' : 'rgba(51,144,236,0.22)',
                            transition: 'width 0.3s ease',
                          }}
                        />
                      )}
                      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
                        <span>
                          {voted ? '✓ ' : ''}
                          {opt.text}
                          {hasVotedAny && isCorrect ? ' ✅' : ''}
                        </span>
                        {hasVotedAny && <strong style={{ fontSize: 12.5 }}>{opt.percentage}%</strong>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {message.type === 'location' && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${message.metadata?.lat}&mlon=${message.metadata?.lng}#map=15/${message.metadata?.lat}/${message.metadata?.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '6px 4px',
                color: 'inherit',
                textDecoration: 'none',
                minWidth: 200,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'rgba(229,57,53,0.18)',
                  color: '#ff6b6b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MapPin size={22} />
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{t(lang, 'location')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }} dir="ltr">
                  {Number(message.metadata?.lat || 0).toFixed(4)}, {Number(message.metadata?.lng || 0).toFixed(4)}
                </div>
              </div>
            </a>
          )}

          {message.type === 'call' && renderCallBubble()}

          {message.content && message.type !== 'sticker' && message.type !== 'poll' && (
            <div className="msg-text">{renderFormattedText(message.content)}</div>
          )}

          {/* Meta Timestamp + Checks */}
          <div
            className="msg-meta"
            style={
              isTransparent
                ? {
                    background: 'var(--bg-pill)',
                    color: '#fff',
                    padding: '2px 8px',
                    borderRadius: 10,
                    marginTop: 5,
                  }
                : undefined
            }
          >
            {message.isPinned && <Pin size={11} />}
            {chat.type === 'channel' && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                <Eye size={11} /> {message.viewsCount}
              </span>
            )}
            {message.isEdited && <span>{t(lang, 'edited')}</span>}
            <span>{formatTime(message.createdAt)}</span>
            {isMine && (
              message.isRead ? (
                <CheckCheck size={14} color={isTransparent ? '#87c5ff' : 'var(--accent-bright)'} />
              ) : (
                <Check size={14} />
              )
            )}
          </div>

          <div style={{ clear: 'both' }} />

          {message.reactions.length > 0 && (
            <div className="msg-reactions">
              {message.reactions.map((r) => (
                <button
                  key={r.emoji}
                  className={`reaction-pill ${r.me ? 'me' : ''}`}
                  onClick={() => handleReact(r.emoji)}
                >
                  <span>{r.emoji}</span>
                  <span>{r.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {!isMine && (
          <div className="msg-hover-bar">
            {QUICK_REACTIONS.slice(0, 4).map((em) => (
              <button key={em} onClick={() => handleReact(em)} style={{ padding: '2px 4px', fontSize: 15 }}>
                {em}
              </button>
            ))}
            <button onClick={() => setReplyTo(message)} style={{ padding: 4 }} title={t(lang, 'reply')}>
              <Reply size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Right-click Context Menu */}
      {menuPos && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 199 }}
            onClick={() => setMenuPos(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuPos(null);
            }}
          />
          <div
            className="popover-menu"
            style={{
              top: Math.max(16, Math.min(menuPos.y, window.innerHeight - 350)),
              left: Math.max(12, Math.min(menuPos.x - 100, window.innerWidth - 230)),
              minWidth: 215,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-around', padding: '4px 4px 8px', borderBottom: '1px solid var(--border-subtle)', marginBottom: 4 }}>
              {QUICK_REACTIONS.slice(0, 6).map((em) => (
                <button key={em} onClick={() => handleReact(em)} style={{ fontSize: 18 }}>
                  {em}
                </button>
              ))}
            </div>
            <button
              className="popover-item"
              onClick={() => {
                setMenuPos(null);
                setReplyTo(message);
              }}
            >
              <Reply size={16} />
              {t(lang, 'reply')}
            </button>
            {message.content && (
              <button className="popover-item" onClick={handleCopy}>
                <Copy size={16} />
                {t(lang, 'copy')}
              </button>
            )}
            {message.mediaUrl && (
              <a
                href={message.mediaUrl}
                download={message.mediaName || `peloro-${message.type}`}
                className="popover-item"
                style={{ textDecoration: 'none', color: 'inherit' }}
                onClick={() => setMenuPos(null)}
              >
                <Download size={16} />
                {lang === 'fa' ? 'ذخیره در دستگاه' : 'Save to device'}
              </a>
            )}
            <button
              className="popover-item"
              onClick={() => {
                setMenuPos(null);
                setForwardMessage(message);
              }}
            >
              <Forward size={16} />
              {t(lang, 'forward')}
            </button>
            <button className="popover-item" onClick={handlePin}>
              <Pin size={16} />
              {message.isPinned ? t(lang, 'unpin') : t(lang, 'pin')}
            </button>
            {isMine && message.type === 'text' && (
              <button
                className="popover-item"
                onClick={() => {
                  setMenuPos(null);
                  setEditingMessage(message);
                }}
              >
                <Edit3 size={16} />
                {t(lang, 'edit')}
              </button>
            )}
            <button className="popover-item danger" onClick={() => handleDelete(false)}>
              <Trash2 size={16} />
              {t(lang, 'deleteForMe')}
            </button>
            {(isMine || chat.myRole === 'owner' || chat.myRole === 'admin') && (
              <button className="popover-item danger" onClick={() => handleDelete(true)}>
                <Trash2 size={16} />
                {t(lang, 'deleteForEveryone')}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
};
