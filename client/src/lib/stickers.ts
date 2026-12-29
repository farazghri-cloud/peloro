export const QUICK_REACTIONS = ['❤️', '👍', '🔥', '😂', '😮', '😢', '🎉', '🙏'];

export const EMOJI_CATEGORIES = [
  {
    name: '😀',
    emojis: [
      '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','😮‍💨','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🤧','🥵','🥶','🥴','😵','🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','💀','🤡','👻','👽','🤖',
    ],
  },
  {
    name: '👋',
    emojis: [
      '👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','🫶','👐','🤲','🤝','🙏','💪','🦾','🧠','🫀','👀','👁️',
    ],
  },
  {
    name: '❤️',
    emojis: [
      '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❤️‍🔥','❤️‍🩹','💕','💞','💓','💗','💖','💘','💝','💟','✨','🔥','💥','💯','⭐','🌟','💫','🎉','🎊','🎈','🎁','🏆','🥇','🎯','🚀','⚡','💎',
    ],
  },
  {
    name: '🍕',
    emojis: [
      '☕','🍵','🧋','🍺','🍷','🥂','🍕','🍔','🍟','🌭','🌮','🌯','🍣','🍜','🍝','🍰','🎂','🍩','🍪','🍫','🍿','🍓','🍒','🍑','🍉','🍇','🍎','🥑','🌶️',
    ],
  },
  {
    name: '🌍',
    emojis: [
      '🌍','🌙','☀️','🌈','☁️','❄️','🌊','🌸','🌹','🌻','🌴','🍀','🐶','🐱','🦊','🐻','🐼','🦁','🐯','🦄','🦋','🐝','🐬','🦅','🦉',
    ],
  },
];

export interface StickerItem {
  id: string;
  emoji: string;
  label: string;
  bg: string;
  accent: string;
}

export const BUILTIN_STICKERS: StickerItem[] = [
  { id: 'stk_hi', emoji: '👋', label: 'سلام!', bg: 'linear-gradient(135deg,#37aee2,#1e96c8)', accent: '#ffffff' },
  { id: 'stk_love', emoji: '😍', label: 'عالیه!', bg: 'linear-gradient(135deg,#ff6b81,#ff4757)', accent: '#ffffff' },
  { id: 'stk_fire', emoji: '🔥', label: 'آتیشی!', bg: 'linear-gradient(135deg,#ff9f43,#ee5253)', accent: '#ffffff' },
  { id: 'stk_lol', emoji: '🤣', label: 'هههه', bg: 'linear-gradient(135deg,#feca57,#ff9f43)', accent: '#1a1a1a' },
  { id: 'stk_ok', emoji: '👌', label: 'حله!', bg: 'linear-gradient(135deg,#2ed573,#1e90ff)', accent: '#ffffff' },
  { id: 'stk_rocket', emoji: '🚀', label: 'بزن بریم', bg: 'linear-gradient(135deg,#5f27cd,#341f97)', accent: '#ffffff' },
  { id: 'stk_party', emoji: '🥳', label: 'مبارکه!', bg: 'linear-gradient(135deg,#ff6b81,#a55eea)', accent: '#ffffff' },
  { id: 'stk_cool', emoji: '😎', label: 'خفن', bg: 'linear-gradient(135deg,#2f3542,#57606f)', accent: '#ffffff' },
  { id: 'stk_think', emoji: '🤔', label: 'بذار فکر کنم', bg: 'linear-gradient(135deg,#48dbfb,#0abde3)', accent: '#111111' },
  { id: 'stk_thanks', emoji: '🙏', label: 'ممنون!', bg: 'linear-gradient(135deg,#1dd1a1,#10ac84)', accent: '#ffffff' },
  { id: 'stk_heart', emoji: '💖', label: 'عشقی', bg: 'linear-gradient(135deg,#f368e0,#ff9ff3)', accent: '#ffffff' },
  { id: 'stk_sleep', emoji: '😴', label: 'شب بخیر', bg: 'linear-gradient(135deg,#222f3e,#576574)', accent: '#ffffff' },
];
