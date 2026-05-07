export interface ForumSection {
  id: string;
  name: string;
  url: string;
  threads?: number;
}

export interface ForumCategory {
  name: string;
  sections: ForumSection[];
}

export interface Thread {
  id: string;
  title: string;
  author: string;
  authorId?: string;
  replies: number;
  views: number;
  lastPostTime: string;
  lastPostAuthor: string;
  url: string;
  isSticky: boolean;
  isClosed: boolean;
}

export interface User {
  username: string;
  uid: string;
  avatar?: string;
  group?: string;
}

export interface Post {
  id: string;
  author: User;
  content: string;
  postTime: string;
  floor: number;
}

export interface ThreadData {
  id: string;
  title: string;
  posts: Post[];
  totalPages: number;
  currentPage: number;
}

export interface Tab {
  id: string;
  type: 'section' | 'thread';
  title: string;
  data: ForumSection | ThreadData;
  url?: string;
  parentId?: string;
}

export interface AppState {
  tabs: Tab[];
  activeTabId: string | null;
  history: string[];
  auth: {
    username: string;
    cookies: Record<string, string>;
  } | null;
}

export type AppAction =
  | { type: 'ADD_TAB'; payload: Tab }
  | { type: 'CLOSE_TAB'; payload: string }
  | { type: 'SWITCH_TAB'; payload: string }
  | { type: 'SET_AUTH'; payload: AppState['auth'] }
  | { type: 'CLEAR_AUTH' };
