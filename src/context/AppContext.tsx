import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { Employee, NotificationItem, SystemSettings } from '../types/caregrid';
import {
  authService,
  notificationService,
  settingsService,
} from '../services';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface AppContextValue {
  loading: boolean;
  currentUser: Employee | null;
  settings: SystemSettings | null;
  notifications: NotificationItem[];
  unreadCount: number;
  dataVersion: number;
  taraDrawerOpen: boolean;
  setTaraDrawerOpen: (open: boolean) => void;
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  login: (identifier: string, password: string) => Promise<Employee>;
  logout: () => Promise<void>;
  refreshAll: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [taraDrawerOpen, setTaraDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { ...toast, id }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast]
  );

  const loadSessionContext = useCallback(async () => {
    const user = await authService.getCurrentSession();
    setCurrentUser(user);
    if (user) {
      const [loadedSettings, loadedNotifs] = await Promise.all([
        settingsService.getSettings(),
        notificationService.listForCurrentUser(),
      ]);
      setSettings(loadedSettings);
      setNotifications(loadedNotifs);
    } else {
      setSettings(null);
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadSessionContext();
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadSessionContext]);

  const refreshAll = useCallback(async () => {
    await loadSessionContext();
    setDataVersion((v) => v + 1);
  }, [loadSessionContext]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const user = await authService.login(identifier, password);
      await loadSessionContext();
      setDataVersion((v) => v + 1);
      return user;
    },
    [loadSessionContext]
  );

  const logout = useCallback(async () => {
    await authService.logout();
    setCurrentUser(null);
    setSettings(null);
    setNotifications([]);
    setTaraDrawerOpen(false);
    setDataVersion((v) => v + 1);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <AppContext.Provider
      value={{
        loading,
        currentUser,
        settings,
        notifications,
        unreadCount,
        dataVersion,
        taraDrawerOpen,
        setTaraDrawerOpen,
        toasts,
        addToast,
        dismissToast,
        login,
        logout,
        refreshAll,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
