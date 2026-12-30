import React, { useEffect, useState } from 'react';
import { Bookmark, Ghost, Megaphone, Users } from 'lucide-react';
import { getInitials } from '../lib/format';

interface AvatarProps {
  name: string;
  url?: string;
  color?: string;
  size?: number;
  isOnline?: boolean;
  type?: 'saved' | 'private' | 'group' | 'channel';
  pulse?: boolean;
  deleted?: boolean;
}

const GRADIENT_MAP: Record<string, [string, string]> = {
  '#e17076': ['#ff858c', '#d94854'],
  '#faa774': ['#ffbe76', '#eb7a34'],
  '#a695e7': ['#b89bff', '#7c5ce0'],
  '#7bc862': ['#8de070', '#4caf50'],
  '#6ec9cb': ['#7de3e6', '#33a8b5'],
  '#65aadd': ['#72c6ff', '#2c82d6'],
  '#ee7aae': ['#ff8ec3', '#d6458a'],
  '#f39c12': ['#ffbe42', '#e08200'],
  '#2ecc71': ['#55e691', '#1fa657'],
};

function getAvatarGradient(color: string): string {
  const pair = GRADIENT_MAP[color.toLowerCase()];
  if (pair) return `linear-gradient(180deg, ${pair[0]} 0%, ${pair[1]} 100%)`;
  return `linear-gradient(180deg, ${color} 0%, ${color}cc 100%)`;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  url,
  color = '#65aadd',
  size = 48,
  isOnline = false,
  type = 'private',
  pulse = false,
  deleted = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [url]);

  const fontSize = Math.max(12, Math.round(size * 0.36));
  const showImage = Boolean(url) && !imgFailed;
  const bgGradient = getAvatarGradient(color);

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
        animation: pulse ? 'avatarPulse 1.8s infinite' : undefined,
      }}
    >
      {deleted ? (
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            background: 'linear-gradient(180deg, #9aa8b8 0%, #667382 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.22), 0 2px 8px rgba(0,0,0,0.2)',
          }}
        >
          <Ghost size={Math.round(size * 0.48)} />
        </div>
      ) : type === 'saved' ? (
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            background: 'linear-gradient(180deg, #56ccf2 0%, #2f80ed 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.3), 0 3px 10px rgba(47,128,237,0.3)',
          }}
        >
          <Bookmark size={Math.round(size * 0.44)} fill="#fff" />
        </div>
      ) : showImage ? (
        <img
          src={url}
          alt={name}
          onError={() => setImgFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            objectFit: 'cover',
            display: 'block',
            background: bgGradient,
            boxShadow: '0 2px 8px rgba(0,0,0,0.24)',
          }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            background: bgGradient,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontWeight: 700,
            fontSize,
            letterSpacing: '0.02em',
            userSelect: 'none',
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.25), 0 2px 8px rgba(0,0,0,0.2)',
          }}
        >
          {type === 'channel' ? (
            <Megaphone size={Math.round(size * 0.42)} />
          ) : type === 'group' && !name ? (
            <Users size={Math.round(size * 0.42)} />
          ) : (
            getInitials(name)
          )}
        </div>
      )}

      {isOnline && type === 'private' && !deleted && (
        <span
          style={{
            position: 'absolute',
            bottom: 0,
            insetInlineEnd: 0,
            width: Math.max(11, Math.round(size * 0.26)),
            height: Math.max(11, Math.round(size * 0.26)),
            borderRadius: '50%',
            background: 'var(--online)',
            border: '2.5px solid var(--bg-sidebar)',
            boxShadow: '0 0 6px rgba(77, 205, 94, 0.55)',
          }}
        />
      )}
    </div>
  );
};
