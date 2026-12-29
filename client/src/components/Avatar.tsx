import React from 'react';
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
  const fontSize = Math.max(12, Math.round(size * 0.36));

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
            background: 'linear-gradient(135deg, #8c9aa8, #6b7885)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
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
            background: 'linear-gradient(135deg, #37aee2, #1e96c8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
          }}
        >
          <Bookmark size={Math.round(size * 0.45)} fill="#fff" />
        </div>
      ) : url ? (
        <img
          src={url}
          alt={name}
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            background: `linear-gradient(135deg, ${color}, ${color}cc)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontWeight: 700,
            fontSize,
            userSelect: 'none',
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
            width: Math.max(10, Math.round(size * 0.26)),
            height: Math.max(10, Math.round(size * 0.26)),
            borderRadius: '50%',
            background: 'var(--online)',
            border: '2px solid var(--bg-header)',
          }}
        />
      )}
    </div>
  );
};
