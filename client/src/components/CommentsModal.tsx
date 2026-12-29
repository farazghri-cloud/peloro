import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Trash2, X } from 'lucide-react';
import { MessageComment } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { formatTime } from '../lib/format';

export const CommentsModal: React.FC = () => {
  const { user, chats, commentsMessage, setCommentsMessage, lang, showToast } = useStore();
  const [comments, setComments] = useState<MessageComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const chat = commentsMessage ? chats.find((c) => c.id === commentsMessage.chatId) || null : null;
  const isChatAdmin = chat?.myRole === 'owner' || chat?.myRole === 'admin';

  useEffect(() => {
    if (!commentsMessage) {
      setComments([]);
      setText('');
      return;
    }
    setLoading(true);
    api
      .get<{ comments: MessageComment[] }>(`/api/messages/${commentsMessage.id}/comments`)
      .then((res) => {
        setComments(res.comments || []);
        requestAnimationFrame(() => {
          if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    const sock = getSocket();
    if (!sock) return;

    const onNewComment = (c: MessageComment) => {
      if (c.messageId !== commentsMessage.id) return;
      setComments((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]));
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
      });
    };

    const onDeletedComment = (d: { commentId: string; messageId: string }) => {
      if (d.messageId !== commentsMessage.id) return;
      setComments((prev) => prev.filter((x) => x.id !== d.commentId));
    };

    sock.on('comment:new', onNewComment);
    sock.on('comment:deleted', onDeletedComment);
    return () => {
      sock.off('comment:new', onNewComment);
      sock.off('comment:deleted', onDeletedComment);
    };
  }, [commentsMessage?.id]);

  if (!commentsMessage) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await api.post(`/api/messages/${commentsMessage.id}/comments`, { content: trimmed });
      setText('');
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/comments/${id}`);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setCommentsMessage(null)}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageCircle size={18} color="var(--accent-bright)" />
            <span>
              {t(lang, 'comments')} ({comments.length})
            </span>
          </span>
          <button className="icon-btn" onClick={() => setCommentsMessage(null)}>
            <X size={20} />
          </button>
        </div>

        {/* Post Preview Snippet */}
        <div
          style={{
            padding: '10px 16px',
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-subtle)',
            fontSize: 13,
            color: 'var(--text-secondary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {commentsMessage.content || commentsMessage.mediaName || commentsMessage.type}
        </div>

        <div
          ref={listRef}
          className="modal-body"
          style={{ maxHeight: '50vh', minHeight: 200, gap: 10 }}
        >
          {loading ? (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>...</div>
          ) : comments.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)', fontSize: 13.5 }}>
              {t(lang, 'noCommentsYet')}
            </div>
          ) : (
            comments.map((c) => {
              const canDel = user && (c.userId === user.id || user.isAdmin || isChatAdmin);
              return (
                <div
                  key={c.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    background: 'var(--bg-surface)',
                    padding: '9px 11px',
                    borderRadius: 12,
                  }}
                >
                  <Avatar
                    name={c.sender?.displayName || 'U'}
                    url={c.sender?.avatarUrl}
                    color={c.sender?.avatarColor}
                    size={34}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span>{c.sender?.displayName || 'User'}</span>
                        {c.sender?.statusEmoji && <span>{c.sender.statusEmoji}</span>}
                        {c.sender?.isAdmin && <AdminStar size={13} />}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{formatTime(c.createdAt)}</span>
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {c.content}
                    </div>
                  </div>
                  {canDel && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 28, height: 28, color: '#ff6b6b' }}
                      onClick={() => handleDelete(c.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <input
            className="field-input"
            placeholder={t(lang, 'writeComment')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            autoFocus
          />
          <button
            type="submit"
            className="btn-primary"
            style={{ height: 42, padding: '0 14px', flexShrink: 0 }}
            disabled={sending || !text.trim()}
          >
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
};
