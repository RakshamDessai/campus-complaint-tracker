import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Bell, AlertTriangle, CheckCircle2, Wrench, Clock, Trash2, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useComplaints } from '../../context/ComplaintContext';
import { useToast } from '../../context/ToastContext';
import { markNotificationsRead } from '../../lib/db';

export default function NotificationsDrawer({ isOpen, onClose }) {
  const { complaints } = useComplaints();
  const { toast } = useToast();
  const [filter, setFilter] = useState('All');
  const [clearedIds, setClearedIds] = useState([]);

  // Build real-time notifications from live complaints in context
  const notifications = useMemo(() => {
    const list = [];
    (complaints || []).slice(0, 12).forEach((c) => {
      const id = c.Complaint_ID || c.complaint_id;
      const status = c.Status || c.status;
      const title = c.Title || c.title || c.description || 'Campus Grievance';
      const room = c.Room_No || c.room_no || 'Campus';
      const staff = c.Assigned_Staff || c.assigned_staff;
      const isEscalated = c.Is_Escalated || c.is_escalated || status === 'Escalated';
      const time = c.Updated_At || c.Created_At || 'Recent';

      if (isEscalated) {
        list.push({
          id: `notif-esc-${id}`,
          type: 'escalation',
          title: 'SLA Escalation Alert',
          time,
          ticketId: id,
          message: `"${title.slice(0, 60)}" (${room}) requires urgent attention.`,
          badge: 'Critical Escalation',
        });
      } else if (status === 'Resolved') {
        list.push({
          id: `notif-res-${id}`,
          type: 'resolved',
          title: 'Complaint Resolved',
          time,
          ticketId: id,
          message: `"${title.slice(0, 60)}" has been marked Resolved.`,
          badge: 'Resolved',
        });
      } else if (status === 'Assigned' || status === 'In-Progress') {
        list.push({
          id: `notif-asg-${id}`,
          type: 'assigned',
          title: status === 'In-Progress' ? 'Repair In-Progress' : 'Technician Assigned',
          time,
          ticketId: id,
          message: `${staff ? staff + ' is handling' : 'Work active on'} "${title.slice(0, 55)}" (${room}).`,
          badge: status,
        });
      } else {
        list.push({
          id: `notif-open-${id}`,
          type: 'assigned',
          title: 'Ticket Open in Queue',
          time,
          ticketId: id,
          message: `"${title.slice(0, 60)}" (${room}) is awaiting technician assignment.`,
          badge: 'Open',
        });
      }
    });
    return list.filter(n => !clearedIds.includes(n.id));
  }, [complaints, clearedIds]);

  const filteredNotifs = notifications.filter(n => {
    if (filter === 'Escalations') return n.type === 'escalation';
    if (filter === 'Assigned') return n.type === 'assigned';
    return true;
  });

  const handleClearAll = async () => {
    const count = notifications.length;
    setClearedIds(prev => [...prev, ...notifications.map(n => n.id)]);
    try {
      await markNotificationsRead();
    } catch {
      // ignore if notification table isn't populated
    }
    toast.info(
      `Marked ${count} active alerts as acknowledged. Your operational inbox is cleared.`,
      {
        title: 'Notifications Cleared',
        badge: 'Inbox Zero'
      }
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          
          {/* Dimmed Backdrop Overlay with Soft Blur and Fade-In Animation */}
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm cursor-pointer"
          />

          {/* Slide-out Drawer with Fluid Spring Motion */}
          <div className="absolute inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="w-screen max-w-md bg-white border-l border-slate-200 shadow-2xl pointer-events-auto flex flex-col justify-between"
            >
              
              {/* Drawer Header */}
              <div className="p-5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center border border-blue-400/40 shadow-sm">
                    <Bell className="w-5 h-5 text-white animate-pulse" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white leading-tight">Campus Alerts &amp; Notifications</h2>
                    <p className="text-[11px] text-slate-400">Real-time status updates and SLA events</p>
                  </div>
                </div>
                <button 
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                  title="Close Drawer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Filter Pills */}
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex gap-1.5 text-xs font-semibold">
                  {['All', 'Escalations', 'Assigned'].map(f => (
                    <button
                      key={f}
                      onClick={() => setFilter(f)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                        filter === f 
                          ? 'bg-blue-600 text-white shadow-sm' 
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                {notifications.length > 0 && (
                  <button
                    onClick={handleClearAll}
                    className="text-[11px] text-slate-500 hover:text-rose-600 font-medium flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" /> Clear All
                  </button>
                )}
              </div>

              {/* Notifications Scroll Area with Staggered Fade-Up */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {filteredNotifs.length === 0 ? (
                  <motion.div 
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="py-16 text-center text-slate-400 text-xs"
                  >
                    <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
                    All caught up! No active notifications.
                  </motion.div>
                ) : (
                  filteredNotifs.map((n, idx) => (
                    <motion.div
                      key={n.id}
                      initial={{ opacity: 0, x: 25 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.06, duration: 0.25 }}
                      whileHover={{ scale: 1.01, transition: { duration: 0.15 } }}
                      className={`p-3.5 rounded-xl border transition-all ${
                        n.type === 'escalation' ? 'bg-rose-50/80 border-rose-200 text-rose-950 hover:border-rose-300' :
                        n.type === 'resolved' ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950 hover:border-emerald-300' :
                        'bg-blue-50/80 border-blue-200 text-blue-950 hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-bold flex items-center gap-1.5">
                          {n.type === 'escalation' && <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />}
                          {n.type === 'assigned' && <Wrench className="w-3.5 h-3.5 text-blue-600" />}
                          {n.type === 'resolved' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                          <span>{n.title}</span>
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">{n.time}</span>
                      </div>
                      
                      <p className="text-xs text-slate-600 leading-relaxed mt-1 mb-2">
                        {n.message}
                      </p>

                      <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-200/60">
                        <span className="font-mono text-slate-500 font-semibold">{n.ticketId}</span>
                        <Link
                          to={`/complaints/${n.ticketId}`}
                          onClick={onClose}
                          className="font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 group"
                        >
                          <span>View Ticket</span>
                          <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </Link>
                      </div>
                    </motion.div>
                  ))
                )}
              </div>

              {/* Drawer Footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 text-center text-[11px] text-slate-400 font-medium">
                Real-Time Campus Alert &amp; SLA Notification Center
              </div>

            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>
  );
}
