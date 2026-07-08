import React, { createContext, useContext, useReducer } from 'react';
import type { ReactNode, Dispatch } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import type { AppState, AppAction, Tab } from '../types';
import { setAuthCookies } from '../services/api';

interface AppContextType {
  state: AppState;
  dispatch: Dispatch<AppAction>;
}

const initialState: AppState = {
  tabs: [],
  activeTabId: null,
  history: [],
  auth: null,
};

function normalizeState(state: AppState): AppState {
  const tabs = Array.isArray(state.tabs) ? state.tabs : [];
  const activeTabId = tabs.some((tab) => tab.id === state.activeTabId) ? state.activeTabId : null;
  const rawHistory = Array.isArray((state as Partial<AppState>).history) ? (state as Partial<AppState>).history ?? [] : [];
  const tabIds = new Set(tabs.map((tab) => tab.id));
  const history = rawHistory.filter((id): id is string => typeof id === 'string' && tabIds.has(id));

  if (activeTabId && history[history.length - 1] !== activeTabId) {
    const deduped = history.filter((id) => id !== activeTabId);
    deduped.push(activeTabId);
    return {
      ...state,
      tabs,
      activeTabId,
      history: deduped,
    };
  }

  return {
    ...state,
    tabs,
    activeTabId,
    history,
  };
}

function pushHistory(history: string[], tabId: string): string[] {
  return [...history.filter((id) => id !== tabId), tabId];
}

function getPreviousExistingHistory(
  history: string[],
  existingTabIds: Set<string>,
  excludedIds: Set<string>,
): string | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const tabId = history[i];
    if (!excludedIds.has(tabId) && existingTabIds.has(tabId)) {
      return tabId;
    }
  }
  return null;
}

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'ADD_TAB': {
      const existingTab = state.tabs.find(tab => tab.id === action.payload.id);
      if (existingTab) {
        return {
          ...state,
          activeTabId: action.payload.id,
          history: pushHistory(state.history, action.payload.id),
        };
      }
      return {
        ...state,
        tabs: [...state.tabs, action.payload],
        activeTabId: action.payload.id,
        history: pushHistory(state.history, action.payload.id),
      };
    }
    case 'CLOSE_TAB': {
      const closingTab = state.tabs.find(tab => tab.id === action.payload);
      const removedIds = new Set([action.payload]);
      if (closingTab?.type === 'section') {
        state.tabs.forEach((tab) => {
          if (tab.parentId === action.payload) {
            removedIds.add(tab.id);
          }
        });
      }

      const newTabs = state.tabs.filter(tab => !removedIds.has(tab.id));
      const newHistory = state.history.filter(tabId => !removedIds.has(tabId));
      const existingTabIds = new Set(newTabs.map((tab) => tab.id));

      let newActiveId = state.activeTabId;
      let nextHistory = newHistory;

      if (action.payload === state.activeTabId || !newTabs.find(t => t.id === state.activeTabId)) {
        newActiveId = getPreviousExistingHistory(state.history, existingTabIds, removedIds);
        nextHistory = newActiveId ? pushHistory(newHistory, newActiveId) : newHistory;
      }

      return {
        ...state,
        tabs: newTabs,
        activeTabId: newActiveId,
        history: nextHistory,
      };
    }
    case 'SWITCH_TAB':
      return {
        ...state,
        activeTabId: action.payload,
        history: pushHistory(state.history, action.payload),
      };
    case 'SET_AUTH':
      return {
        ...state,
        auth: action.payload,
      };
    case 'CLEAR_AUTH':
      return {
        ...state,
        auth: null,
      };
    default:
      return state;
  }
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [savedState, setSavedState] = useLocalStorage<AppState>('s1reader-state', initialState);
  const [state, dispatch] = useReducer(appReducer, savedState, normalizeState);

  // Save state to localStorage on every change
  React.useEffect(() => {
    setSavedState(state);
    setAuthCookies(state.auth?.cookies);
  }, [state, setSavedState]);

  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextType {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}

// Helper functions
export function addTab(dispatch: Dispatch<AppAction>, tab: Tab) {
  dispatch({ type: 'ADD_TAB', payload: tab });
}

export function closeTab(dispatch: Dispatch<AppAction>, tabId: string) {
  dispatch({ type: 'CLOSE_TAB', payload: tabId });
}

export function switchTab(dispatch: Dispatch<AppAction>, tabId: string) {
  dispatch({ type: 'SWITCH_TAB', payload: tabId });
}
