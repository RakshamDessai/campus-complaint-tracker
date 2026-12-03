import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest } from '../lib/api';

const DbInspectorContext = createContext(null);

export function DbInspectorProvider({ children }) {
  const [logs, setLogs] = useState([
    {
      id: 'init-1',
      k: 'dim',
      t: '-- Database Inspector ready. Every action executes real PostgreSQL queries & triggers below.',
      ts: new Date().toLocaleTimeString('en-US', { hour12: false }),
    },
  ]);
  const [indexActive, setIndexActive] = useState(false);
  const [demoDayOffset, setDemoDayOffset] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState('activity');
  const logEndRef = useRef(null);

  const appendEvents = useCallback((events = []) => {
    if (!Array.isArray(events) || events.length === 0) return;
    const nowStr = new Date().toLocaleTimeString('en-US', { hour12: false });
    const formatted = events.map((ev, idx) => ({
      id: ev.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${idx}`,
      k: ev.k || 'sql',
      t: ev.t || String(ev),
      ts: ev.ts || nowStr,
    }));

    setLogs(prev => {
      const cleaned = prev.length === 1 && prev[0].id === 'init-1' ? [] : prev;
      // Avoid StrictMode duplicate back-to-back identical SQL bursts
      const lastSql = [...cleaned].reverse().find(x => x.k === 'sql');
      const incomingFirstSql = formatted.find(x => x.k === 'sql');
      if (lastSql && incomingFirstSql && lastSql.t === incomingFirstSql.t && cleaned.length > 0 && cleaned[cleaned.length - 1].ts === nowStr) {
        return cleaned;
      }
      return [...cleaned, ...formatted].slice(-120);
    });
  }, []);

  const clearLogs = useCallback(async () => {
    setLogs([
      {
        id: 'cleared-1',
        k: 'dim',
        t: '-- Log cleared. Perform any action to stream live SQL, triggers, and events.',
        ts: new Date().toLocaleTimeString('en-US', { hour12: false }),
      },
    ]);
    try {
      await apiRequest('/inspector/clear', 'POST');
    } catch {
      // Ignore network clear error
    }
  }, []);

  // Listen to global dbms:query-executed events emitted by api.js
  useEffect(() => {
    const handler = (e) => {
      const detail = e.detail;
      if (!detail) return;

      if (typeof detail.demoDayOffset === 'number') {
        setDemoDayOffset(detail.demoDayOffset);
      }

      if (Array.isArray(detail.inspectorEvents) && detail.inspectorEvents.length > 0) {
        appendEvents(detail.inspectorEvents);
        return;
      }

      if (detail.sql) {
        const events = [{ k: 'sql', t: detail.sql.replace(/\s+/g, ' ').trim() }];
        if (!detail.success && detail.errorMsg) {
          events.push({ k: 'rej', t: detail.errorMsg });
        } else {
          events.push({ k: 'ok', t: `OK (${detail.durationMs ?? 0}ms)` });
        }
        appendEvents(events);
      }
    };

    window.addEventListener('dbms:query-executed', handler);
    return () => window.removeEventListener('dbms:query-executed', handler);
  }, [appendEvents]);

  return (
    <DbInspectorContext.Provider
      value={{
        logs,
        appendEvents,
        clearLogs,
        indexActive,
        setIndexActive,
        demoDayOffset,
        setDemoDayOffset,
        inspectorOpen,
        setInspectorOpen,
        inspectorTab,
        setInspectorTab,
        logEndRef,
      }}
    >
      {children}
    </DbInspectorContext.Provider>
  );
}

export function useDbInspector() {
  const ctx = useContext(DbInspectorContext);
  if (!ctx) throw new Error('useDbInspector must be used within DbInspectorProvider');
  return ctx;
}
