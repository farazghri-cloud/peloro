import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { Avatar } from './Avatar';

export const QrCodeModal: React.FC = () => {
  const { qrModalData, setQrModalData, lang, showToast } = useStore();
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (!qrModalData?.url) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrModalData.url, {
      width: 300,
      margin: 2,
      color: {
        dark: '#0e1621',
        light: '#ffffff',
      },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [qrModalData?.url]);

  if (!qrModalData) return null;

  const copyLink = () => {
    navigator.clipboard?.writeText(qrModalData.url);
    showToast(t(lang, 'copied'));
  };

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `peloro-qr-${(qrModalData.subtitle || 'link').replace(/[^a-z0-9_-]/gi, '')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 550 }} onClick={() => setQrModalData(null)}>
      <div className="modal-card" style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <QrCode size={18} color="var(--accent-bright)" />
            <span>{t(lang, 'qrCode')}</span>
          </span>
          <button className="icon-btn" onClick={() => setQrModalData(null)}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center', gap: 14 }}>
          <Avatar
            name={qrModalData.avatarName}
            url={qrModalData.avatarUrl}
            color={qrModalData.avatarColor}
            size={60}
            type={qrModalData.type || 'private'}
          />
          <div>
            <div style={{ fontWeight: 700, fontSize: 17 }}>{qrModalData.title}</div>
            {qrModalData.subtitle && (
              <div style={{ fontSize: 13.5, color: 'var(--accent-bright)', marginTop: 2 }} dir="ltr">
                {qrModalData.subtitle}
              </div>
            )}
          </div>

          <div
            style={{
              background: '#ffffff',
              padding: 14,
              borderRadius: 20,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
              display: 'inline-flex',
            }}
          >
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR Code" style={{ width: 220, height: 220, display: 'block', borderRadius: 8 }} />
            ) : (
              <div style={{ width: 220, height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#333' }}>
                ...
              </div>
            )}
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {t(lang, 'qrScanHint')}
          </div>

          <div style={{ display: 'flex', gap: 8, width: '100%' }}>
            <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={copyLink}>
              <Copy size={15} />
              {t(lang, 'copyLink')}
            </button>
            <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={downloadQr} disabled={!qrDataUrl}>
              <Download size={15} />
              {t(lang, 'save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
