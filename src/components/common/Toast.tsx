import React, { createContext, useCallback, useContext } from 'react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastContextValue {
  notify: (title: string, variant?: ToastVariant, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const notify = useCallback((_title: string, _variant: ToastVariant = 'info', _description?: string) => {
    // Floating toast popups disabled per user preference
  }, []);

  return <ToastContext.Provider value={{ notify }}>{children}</ToastContext.Provider>;
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
