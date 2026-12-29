import React, { useEffect, useMemo } from 'react';
import { MessageEffectType } from '../types';
import { useStore } from '../store/useStore';

const EFFECT_GLYPHS: Record<MessageEffectType, string[]> = {
  confetti: ['🎉', '🎊', '✨', '🎈', '⭐', '🌟'],
  hearts: ['❤️', '💖', '💕', '💗', '💓', '💘'],
  fire: ['🔥', '💥', '⚡', '✨', '🔥', '☄️'],
  sparkles: ['✨', '🌟', '💫', '⭐', '💎', '✨'],
  thumbs: ['👍', '👏', '🙌', '💯', '🔥', '👍'],
};

export const EFFECT_OPTIONS: Array<{ id: MessageEffectType; icon: string; fa: string; en: string }> = [
  { id: 'confetti', icon: '🎉', fa: 'جشن', en: 'Confetti' },
  { id: 'hearts', icon: '❤️', fa: 'قلب', en: 'Hearts' },
  { id: 'fire', icon: '🔥', fa: 'آتش', en: 'Fire' },
  { id: 'sparkles', icon: '✨', fa: 'درخشش', en: 'Sparkles' },
  { id: 'thumbs', icon: '👍', fa: 'لایک', en: 'Like' },
];

export const MessageEffectsOverlay: React.FC = () => {
  const { activeEffect, clearEffect } = useStore();

  useEffect(() => {
    if (!activeEffect) return;
    const timer = window.setTimeout(() => {
      clearEffect(activeEffect.id);
    }, 2300);
    return () => clearTimeout(timer);
  }, [activeEffect?.id]);

  const particles = useMemo(() => {
    if (!activeEffect) return [];
    const glyphs = EFFECT_GLYPHS[activeEffect.type] || EFFECT_GLYPHS.confetti;
    return Array.from({ length: 28 }, (_, idx) => {
      const seed = (activeEffect.id + idx * 73) % 997;
      const leftPct = 6 + ((seed * 37) % 88);
      const delayMs = (idx % 10) * 75;
      const durationMs = 1400 + ((seed * 19) % 700);
      const sizePx = 22 + (seed % 18);
      const driftPx = ((seed % 2 === 0 ? 1 : -1) * (20 + (seed % 55)));
      const glyph = glyphs[idx % glyphs.length];
      return { id: idx, leftPct, delayMs, durationMs, sizePx, driftPx, glyph };
    });
  }, [activeEffect?.id, activeEffect?.type]);

  if (!activeEffect) return null;

  return (
    <div className="msg-effects-layer" aria-hidden="true">
      {particles.map((p) => (
        <span
          key={`${activeEffect.id}-${p.id}`}
          className={`msg-effect-particle ${activeEffect.type === 'confetti' ? 'fall' : 'rise'}`}
          style={
            {
              left: `${p.leftPct}%`,
              fontSize: `${p.sizePx}px`,
              animationDelay: `${p.delayMs}ms`,
              animationDuration: `${p.durationMs}ms`,
              '--drift-x': `${p.driftPx}px`,
            } as React.CSSProperties
          }
        >
          {p.glyph}
        </span>
      ))}
    </div>
  );
};
