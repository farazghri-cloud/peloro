import React, { useState } from 'react';
import { Globe, Lock, Phone, Send, User as UserIcon } from 'lucide-react';
import { api } from '../lib/api';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';

export const AuthScreen: React.FC = () => {
  const { setAuth, lang, setLang } = useStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.post('/api/auth/login', { username, password });
        await setAuth(res.token, res.user);
      } else {
        const res = await api.post('/api/auth/register', {
          username,
          displayName: displayName || username,
          phone,
          password,
        });
        await setAuth(res.token, res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        height: '100vh',
        width: '100vw',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 50% 0%, #1c3147 0%, var(--bg-app) 65%)',
        padding: 16,
        position: 'relative',
      }}
    >
      <button
        onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}
        className="btn-secondary"
        style={{ position: 'absolute', top: 18, insetInlineEnd: 18 }}
      >
        <Globe size={16} />
        {lang === 'fa' ? 'English' : 'فارسی'}
      </button>

      <div
        style={{
          width: '100%',
          maxWidth: 410,
          background: 'var(--bg-modal)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 20,
          padding: '32px 28px',
          boxShadow: 'var(--shadow)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div
            style={{
              width: 78,
              height: 78,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #37aee2, #1e96c8)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 10px 28px rgba(55, 174, 226, 0.35)',
              marginBottom: 14,
            }}
          >
            <Send size={38} color="#fff" style={{ transform: 'translate(-2px, 1px)' }} />
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 6 }}>Peloro</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{t(lang, 'tagline')}</p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <div>
            <label className="field-label">{t(lang, 'username')}</label>
            <div style={{ position: 'relative' }}>
              <input
                className="field-input"
                dir="ltr"
                placeholder="ali_dev"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
              />
            </div>
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="field-label">{t(lang, 'displayName')}</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    className="field-input"
                    placeholder={lang === 'fa' ? 'علی رضایی' : 'Ali Rezaei'}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <label className="field-label">{t(lang, 'phoneOptional')}</label>
                <input
                  className="field-input"
                  dir="ltr"
                  placeholder="+98 912 000 0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </>
          )}

          <div>
            <label className="field-label">{t(lang, 'password')}</label>
            <input
              className="field-input"
              type="password"
              dir="ltr"
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </div>

          {error && (
            <div
              style={{
                background: 'rgba(229, 57, 53, 0.14)',
                color: '#ff6b6b',
                padding: '9px 12px',
                borderRadius: 10,
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}

          <button type="submit" className="btn-primary" disabled={loading} style={{ marginTop: 6, height: 44 }}>
            {mode === 'login' ? <Lock size={16} /> : <UserIcon size={16} />}
            {loading ? '...' : mode === 'login' ? t(lang, 'signInBtn') : t(lang, 'signUpBtn')}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: 18 }}>
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError('');
            }}
            style={{ color: 'var(--accent-bright)', fontSize: 13.5, fontWeight: 500 }}
          >
            {mode === 'login' ? t(lang, 'noAccount') : t(lang, 'hasAccount')}
          </button>
        </div>

        <div
          style={{
            marginTop: 20,
            paddingTop: 14,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'center',
            gap: 16,
            fontSize: 12,
            color: 'var(--text-muted)',
          }}
        >
          <span>🎙️ Voice</span>
          <span>🎥 Video Notes</span>
          <span>
            <Phone size={12} style={{ verticalAlign: 'middle' }} /> WebRTC Calls
          </span>
        </div>
      </div>
    </div>
  );
};
