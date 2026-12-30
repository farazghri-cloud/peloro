export interface User {
  id: string;
  username: string;
  displayName: string;
  phone: string;
  bio: string;
  avatarUrl: string;
  avatarColor: string;
  isOnline: boolean;
  lastSeen: number;
  lastSeenPrivacy: 'everyone' | 'contacts' | 'nobody';
  lastSeenExceptions?: string[];
  lastSeenHidden?: boolean;
  verified: boolean;
  isAdmin?: boolean;
  isBanned?: boolean;
  notifyPrivate?: boolean;
  notifyGroups?: boolean;
  notifyChannels?: boolean;
  statusEmoji?: string;
  createdAt: number;
  role?: 'owner' | 'admin' | 'member';
  nickname?: string;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  userIds: string[];
  me: boolean;
}

export interface PollOption {
  id: string;
  text: string;
  votes: number;
  percentage: number;
}

export interface PollData {
  id: string;
  question: string;
  isAnonymous: boolean;
  allowsMultiple: boolean;
  isQuiz: boolean;
  correctOptionId: string;
  isClosed: boolean;
  totalVoters: number;
  myVotes: string[];
  options: PollOption[];
}

export interface ReplyPreview {
  id: string;
  senderName: string;
  type: string;
  content: string;
  mediaName: string;
  isDeleted: boolean;
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string | null;
  sender: User | null;
  type:
    | 'text'
    | 'image'
    | 'video'
    | 'audio'
    | 'voice'
    | 'video_note'
    | 'file'
    | 'sticker'
    | 'poll'
    | 'location'
    | 'call'
    | 'system';
  content: string;
  mediaUrl: string;
  mediaName: string;
  mediaSize: number;
  mediaMime: string;
  mediaDuration: number;
  mediaWaveform: number[];
  metadata: Record<string, any>;
  replyToId: string;
  replyTo: ReplyPreview | null;
  forwardFromId: string;
  forwardSenderName: string;
  isEdited: boolean;
  isPinned: boolean;
  isDeleted: boolean;
  isRead: boolean;
  expiresAt: number;
  viewsCount: number;
  commentsCount?: number;
  reactions: ReactionGroup[];
  poll: PollData | null;
  createdAt: number;
  updatedAt: number;
}

export interface Chat {
  id: string;
  type: 'saved' | 'private' | 'group' | 'channel';
  title: string;
  username: string;
  description: string;
  avatarUrl: string;
  avatarColor: string;
  inviteCode: string;
  isPublic?: boolean;
  ownerId: string;
  autoDeleteSeconds: number;
  slowModeSeconds?: number;
  memberCount: number;
  myRole: 'owner' | 'admin' | 'member';
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  folder: string;
  unreadMark: boolean;
  unreadCount: number;
  isDeletedAccount?: boolean;
  blockedByMe?: boolean;
  blockedByPeer?: boolean;
  peer: User | null;
  lastMessage: Message | null;
  pinnedMessages: Message[];
  createdAt: number;
  updatedAt: number;
}

export interface CallRecord {
  id: string;
  chatId: string;
  callType: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: string;
  startedAt: number;
  connectedAt: number;
  endedAt: number;
  durationSeconds: number;
  peer: User | null;
}

export interface ActiveCallState {
  callId: string;
  chatId: string;
  callType: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: 'ringing' | 'connecting' | 'connected';
  peer: User;
  startedAt: number;
  connectedAt: number;
  minimized: boolean;
}

export interface ChatActivity {
  userId: string;
  displayName: string;
  activity: 'typing' | 'recording_voice' | 'recording_video' | 'idle';
  expiresAt: number;
}

export interface CustomSticker {
  id: string;
  creatorId: string;
  imageUrl: string;
  emoji: string;
  label: string;
  createdAt: number;
}

export interface CustomFolder {
  id: string;
  name: string;
  emoji: string;
  chatIds: string[];
  sortOrder: number;
  createdAt: number;
}

export interface MessageComment {
  id: string;
  messageId: string;
  chatId: string;
  userId: string;
  content: string;
  createdAt: number;
  sender: User | null;
}

export interface StoryItem {
  id: string;
  userId: string;
  mediaType: 'image' | 'video' | 'text';
  mediaUrl: string;
  caption: string;
  bgColor: string;
  viewsCount: number;
  viewedByMe: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface StoryGroup {
  user: User;
  stories: StoryItem[];
  hasUnseen: boolean;
  latestAt: number;
}

export type MessageEffectType = 'confetti' | 'hearts' | 'fire' | 'sparkles' | 'thumbs';
export type AccentPreset = 'blue' | 'purple' | 'green' | 'orange' | 'pink' | 'red' | 'teal';

export interface QrModalData {
  title: string;
  subtitle: string;
  url: string;
  avatarName: string;
  avatarUrl?: string;
  avatarColor?: string;
  type?: 'private' | 'group' | 'channel';
}

export interface UserPhoto {
  id: string;
  userId: string;
  url: string;
  isMain: boolean;
  createdAt: number;
}

export interface ProfileGalleryTarget {
  userId: string;
  displayName: string;
  avatarColor?: string;
  fallbackUrl?: string;
  initialPhotoId?: string;
}

export type ThemeMode = 'night' | 'day' | 'tinted' | 'midnight';
export type WallpaperStyle = 'doodle' | 'gradient' | 'minimal' | 'ocean';
export type LangCode = 'fa' | 'en';
export type FolderTab = 'all' | 'unread' | 'private' | 'groups' | 'channels' | 'archived' | (string & {});
