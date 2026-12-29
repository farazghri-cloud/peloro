import React, { useState } from 'react';
import { Check, Edit3, FolderPlus, Trash2, X } from 'lucide-react';
import { CustomFolder } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { Avatar } from './Avatar';

const FOLDER_EMOJIS = ['📁', '💼', '🏠', '❤️', '⭐', '🔥', '🎮', '📚', '✈️', '🎵'];

export const FoldersModal: React.FC = () => {
  const {
    chats,
    customFolders,
    fetchFolders,
    activeModal,
    setActiveModal,
    folderTab,
    setFolderTab,
    lang,
    showToast,
  } = useStore();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('📁');
  const [selectedChatIds, setSelectedChatIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  if (activeModal !== 'folders') return null;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setEmoji('📁');
    setSelectedChatIds([]);
  };

  const startEdit = (f: CustomFolder) => {
    setEditingId(f.id);
    setName(f.name);
    setEmoji(f.emoji || '📁');
    setSelectedChatIds(f.chatIds || []);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      if (editingId) {
        await api.patch(`/api/folders/${editingId}`, {
          name: name.trim(),
          emoji,
          chatIds: selectedChatIds,
        });
      } else {
        await api.post('/api/folders', {
          name: name.trim(),
          emoji,
          chatIds: selectedChatIds,
        });
      }
      await fetchFolders();
      resetForm();
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/folders/${id}`);
      if (folderTab === `custom:${id}`) setFolderTab('all');
      if (editingId === id) resetForm();
      await fetchFolders();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setActiveModal('none')}>
      <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderPlus size={19} color="var(--accent-bright)" />
            <span>{t(lang, 'customFolders')}</span>
          </span>
          <button className="icon-btn" onClick={() => setActiveModal('none')}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 14 }}>
          {/* Existing Custom Folders */}
          {customFolders.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {customFolders.map((f) => (
                <div
                  key={f.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--bg-surface)',
                    padding: '8px 12px',
                    borderRadius: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 18 }}>{f.emoji}</span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{f.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        {f.chatIds.length} {lang === 'fa' ? 'گفتگو' : 'chats'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 32, height: 32 }}
                      onClick={() => startEdit(f)}
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 32, height: 32, color: '#ff6b6b' }}
                      onClick={() => handleDelete(f.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Create / Edit Folder Form */}
          <form
            onSubmit={handleSave}
            style={{
              background: 'var(--bg-surface)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>
              {editingId ? t(lang, 'edit') : t(lang, 'newFolder')}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {FOLDER_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  style={{
                    fontSize: 18,
                    padding: '4px 7px',
                    borderRadius: 8,
                    background: emoji === em ? 'var(--accent-bright)' : 'var(--bg-modal)',
                  }}
                >
                  {em}
                </button>
              ))}
            </div>

            <input
              className="field-input"
              placeholder={t(lang, 'folderName')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={28}
              required
            />

            <div>
              <label className="field-label">
                {t(lang, 'selectChatsForFolder')} ({selectedChatIds.length})
              </label>
              <div style={{ maxHeight: 190, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {chats.map((c) => {
                  const picked = selectedChatIds.includes(c.id);
                  const label = c.type === 'saved' ? t(lang, 'savedMessages') : c.title;
                  return (
                    <div
                      key={c.id}
                      className="chat-item"
                      style={{ padding: '6px 8px' }}
                      onClick={() =>
                        setSelectedChatIds((prev) =>
                          picked ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                    >
                      <Avatar name={label} url={c.avatarUrl} color={c.avatarColor} size={32} type={c.type} />
                      <div style={{ flex: 1, fontSize: 13.5, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {label}
                      </div>
                      {picked && <Check size={17} color="var(--accent-bright)" />}
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={saving || !name.trim()}>
                {saving ? '...' : editingId ? t(lang, 'save') : t(lang, 'create')}
              </button>
              {editingId && (
                <button type="button" className="btn-secondary" onClick={resetForm}>
                  {t(lang, 'cancel')}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
