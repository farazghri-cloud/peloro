import React from 'react';

interface AdminStarProps {
  size?: number;
  title?: string;
}

export const AdminStar: React.FC<AdminStarProps> = ({ size = 15, title = 'Admin' }) => (
  <span
    title={title}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      verticalAlign: 'middle',
      filter: 'drop-shadow(0 0 4px rgba(51, 144, 236, 0.5))',
    }}
  >
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-label={title}>
      <defs>
        <linearGradient id="peloroAdminStar" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#65c7f7" />
          <stop offset="50%" stopColor="#3390ec" />
          <stop offset="100%" stopColor="#8774e1" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.2l2.86 5.8 6.4.93-4.63 4.51 1.09 6.37L12 16.8l-5.72 3.01 1.09-6.37L2.74 8.93l6.4-.93L12 2.2z"
        fill="url(#peloroAdminStar)"
      />
    </svg>
  </span>
);
