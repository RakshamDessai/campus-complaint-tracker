import React, { createContext, useContext, useState, useCallback, useRef } from 'react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [currentToast, setCurrentToast] = useState(null);
  const timerRef = useRef(null);

  const showToast = useCallback((message, type = 'info') => {
    if (!message) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setCurrentToast({
      id: Date.now(),
      message,
      bad: type === 'error' || type === 'warning',
    });
    timerRef.current = setTimeout(() => {
      setCurrentToast(null);
    }, 3200);
  }, []);

  const toast = {
    success: (msg) => showToast(msg, 'success'),
    info: (msg) => showToast(msg, 'info'),
    warning: (msg) => showToast(msg, 'warning'),
    error: (msg) => showToast(msg, 'error'),
  };

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {currentToast && (
        <div
          className={`toast-bar ${currentToast.bad ? 'bad' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span>{currentToast.message}</span>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}
