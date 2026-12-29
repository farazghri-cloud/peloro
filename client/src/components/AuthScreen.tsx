import React, { useEffect, useState } from 'react';
import { CheckCircle2, Globe, Lock, Phone, Send, User as UserIcon, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';

export const AuthScreen: React.FC = () => {
  const { setAuth, lang, setLang } = useStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [regEnabled, setRegEnabled] = useState(true);

  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');

  useEffect(() => {
    api
      .get<{ registrationEnabled: boolean }>('/api/auth/config')
      .then((res) => setRegEnabled(res.registrationEnabled !== false))
      .catch(() => {});
  }, []);

  // Real-time username availability check on Register tab
  useEffect(() => {
    if (mode !== 'register') {
      setUsernameStatus('idle');
      return;
    }
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!/^[a-z0-9_]{3,32}$/.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.get<{ valid: boolean; available: boolean }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        if (!res.valid) setUsernameStatus('invalid');
        else if (res.available) setUsernameStatus('available');
        else setUsernameStatus('taken');
      } catch {
        setUsernameStatus('idle');
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [username, mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'register') {
      if (usernameStatus === 'taken') {
        setError(t(lang, 'usernameTaken'));
        return;
      }
      if (usernameStatus === 'invalid') {
        setError(t(lang, 'usernameInvalid'));
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.post('/api/auth/login', {
          username: username.trim(),
          password,
        });
        await setAuth(res.token, res.user);
      } else {
        const res = await api.post('/api/auth/register', {
          displayName: displayName.trim(),
          username: username.trim(),
          phone: phone.trim(),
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
        height: 'var(--app-height, 100dvh)',
        width: '100vw',
        overflowY: 'auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 50% 0%, #1c3147 0%, var(--bg-app) 65%)',
        padding: 'calc(56px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom))',
        position: 'relative',
      }}
    >
      <button
        onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}
        className="btn-secondary"
        style={{ position: 'fixed', top: 'calc(14px + env(safe-area-inset-top))', insetInlineEnd: 16, zIndex: 10 }}
      >
        <Globe size={16} />
        {lang === 'fa' ? 'English' : 'فارسی'}
      </button>

      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: 'var(--bg-modal)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 20,
          padding: '30px 28px',
          boxShadow: 'var(--shadow)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <div
            style={{
              width: 74,
              height: 74,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #37aee2, #1e96c8)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 10px 28px rgba(55, 174, 226, 0.35)',
              marginBottom: 12,
            }}
          >
            <Send size={36} color="#fff" style={{ transform: 'translate(-2px, 1px)' }} />
          </div>
          <h1 style={{ fontSize: 27, fontWeight: 700, marginBottom: 5 }}>Peloro</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{t(lang, 'tagline')}</p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {mode === 'register' && !regEnabled ? (
            <div
              style={{
                background: 'rgba(229, 57, 53, 0.14)',
                color: '#ff6b6b',
                padding: '12px 14px',
                borderRadius: 12,
                fontSize: 13.5,
                textAlign: 'center',
              }}
            >
              {t(lang, 'registrationClosed')}
            </div>
          ) : (
            <>
              {mode === 'register' && (
                <div>
                  <label className="field-label">{t(lang, 'displayName')} *</label>
                  <input
                    className="field-input"
                    placeholder={lang === 'fa' ? 'مثلاً: علی رضایی' : 'e.g. Ali Rezaei'}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
              )}

              <div>
                <label className="field-label">
                  {mode === 'login' ? t(lang, 'loginIdentifier') : `${t(lang, 'username')} *`}
                </label>
                <input
                  className="field-input"
                  dir="ltr"
                  placeholder={mode === 'login' ? 'ali_dev / 0912...' : 'ali_dev'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoFocus={mode === 'login'}
                  style={
                    mode === 'register' && (usernameStatus === 'taken' || usernameStatus === 'invalid')
                      ? { borderColor: '#e53935' }
                      : mode === 'register' && usernameStatus === 'available'
                        ? { borderColor: '#4dcd5e' }
                        : undefined
                  }
                />
                {mode === 'register' && usernameStatus !== 'idle' && (
                  <div
                    style={{
                      marginTop: 5,
                      fontSize: 12,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      color:
                        usernameStatus === 'available'
                          ? '#4dcd5e'
                          : usernameStatus === 'checking'
                            ? 'var(--text-secondary)'
                            : '#ff6b6b',
                    }}
                  >
                    {usernameStatus === 'available' && <CheckCircle2 size={14} />}
                    {(usernameStatus === 'taken' || usernameStatus === 'invalid') && <XCircle size={14} />}
                    <span>
                      {usernameStatus === 'checking'
                        ? t(lang, 'usernameChecking')
                        : usernameStatus === 'available'
                          ? t(lang, 'usernameAvailable')
                          : usernameStatus === 'taken'
                            ? t(lang, 'usernameTaken')
                            : t(lang, 'usernameInvalid')}
                    </span>
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div>
                  <label className="field-label">{t(lang, 'phoneRequired')} *</label>
                  <input
                    className="field-input"
                    dir="ltr"
                    type="tel"
                    placeholder="09123456789"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                </div>
              )}

              <div>
                <label className="field-label">
                  {t(lang, 'password')} {mode === 'register' ? '*' : ''}
                </label>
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

              <button
                type="submit"
                className="btn-primary"
                disabled={
                  loading ||
                  (mode === 'register' &&
                    (usernameStatus === 'taken' || usernameStatus === 'invalid' || usernameStatus === 'checking'))
                }
                style={{ marginTop: 6, height: 44 }}
              >
                {mode === 'login' ? <Lock size={16} /> : <UserIcon size={16} />}
                {loading ? '...' : mode === 'login' ? t(lang, 'signInBtn') : t(lang, 'signUpBtn')}
              </button>
            </>
          )}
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
            marginTop: 18,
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
