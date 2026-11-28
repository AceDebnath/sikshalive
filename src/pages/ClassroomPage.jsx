import React, { useEffect, useState, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Calendar,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  PlayCircle,
  RefreshCw,
  Video,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import WatermarkedPlayer from '../components/WatermarkedPlayer';

export default function ClassroomPage() {
  const { batchId } = useParams();
  const { user, profile, isAdmin, verifySessionLock } = useAuth();

  const [batch, setBatch] = useState(null);
  const [secrets, setSecrets] = useState(null);
  const [feed, setFeed] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [hasAccess, setHasAccess] = useState(false);
  const [activeTab, setActiveTab] = useState('announcement'); // 'announcement' | 'note' | 'session'
  const [loading, setLoading] = useState(true);
  const [batchExpiry, setBatchExpiry] = useState({ isExpired: false, isArchived: false, isAccessible: true });

  // Realtime channel refs
  const feedChannelRef = useRef(null);
  const sessionsChannelRef = useRef(null);
  const secretsChannelRef = useRef(null);

  const loadClassroom = async () => {
    if (!user?.id || !batchId) return;
    setLoading(true);

    // IMMEDIATE session lock verification on load
    const sessionValid = await verifySessionLock(user.id);
    if (!sessionValid) {
      setLoading(false);
      return; // verifySessionLock will redirect to login
    }

    // Run batch fetch + enrollment check in parallel
    const [{ data: batchData }, { data: enr }] = await Promise.all([
      supabase
        .from('batches')
        .select('id, slug, title, schedule_text, ends_at, is_archived')
        .eq('id', batchId)
        .maybeSingle(),
      isAdmin
        ? Promise.resolve({ data: { status: 'approved' } })
        : supabase
            .from('enrollments')
            .select('status')
            .eq('user_id', user.id)
            .eq('batch_id', batchId)
            .maybeSingle(),
    ]);

    setBatch(batchData || null);
    const isExpired = batchData?.ends_at && new Date(batchData.ends_at) < new Date();
    const isArchived = batchData?.is_archived;
    const isAccessible = !isExpired && !isArchived;
    const allowed = isAdmin || (enr?.status === 'approved' && isAccessible);
    setHasAccess(allowed);

    // Store expiry/archive state for UI
    if (batchData) {
      setBatchExpiry({ isExpired, isArchived, isAccessible });
    }

    if (allowed && batchData) {
      // Fetch secrets + feed + sessions in parallel
      const [{ data: secretData }, { data: feedData }, { data: sessionsData }] = await Promise.all([
        supabase
          .from('batch_secrets')
          .select('youtube_live_id, is_live_now')
          .eq('batch_id', batchId)
          .maybeSingle(),
        supabase
          .from('announcements_and_notes')
          .select('id, type, title, content, created_at')
          .eq('batch_id', batchId)
          .order('created_at', { ascending: false }),
        supabase
          .from('lecture_sessions')
          .select('id, title, description, session_number, scheduled_at, duration_minutes, youtube_live_id, youtube_recording_id, status, pdf_notes_url')
          .eq('batch_id', batchId)
          .order('session_number', { ascending: true }),
      ]);

      setSecrets(secretData || null);
      setFeed(feedData || []);
      setSessions(sessionsData || []);

      // Setup realtime subscriptions for this batch
      setupRealtimeSubscriptions(batchId);
    }

    setLoading(false);
  };

  const setupRealtimeSubscriptions = (currentBatchId) => {
    // Clean up existing subscriptions
    if (feedChannelRef.current) supabase.removeChannel(feedChannelRef.current);
    if (sessionsChannelRef.current) supabase.removeChannel(sessionsChannelRef.current);
    if (secretsChannelRef.current) supabase.removeChannel(secretsChannelRef.current);

    // Feed (announcements & notes) realtime
    const feedChannel = supabase
      .channel(`classroom_feed_${currentBatchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'announcements_and_notes',
          filter: `batch_id=eq.${currentBatchId}`,
        },
        (payload) => {
          console.log('Realtime feed change:', payload);
          
          if (payload.eventType === 'INSERT') {
            setFeed((prev) => {
              if (prev.some((f) => f.id === payload.new.id)) return prev;
              return [payload.new, ...prev];
            });
          } else if (payload.eventType === 'UPDATE') {
            setFeed((prev) =>
              prev.map((f) => (f.id === payload.new.id ? payload.new : f))
            );
          } else if (payload.eventType === 'DELETE') {
            setFeed((prev) => prev.filter((f) => f.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    // Sessions realtime
    const sessionsChannel = supabase
      .channel(`classroom_sessions_${currentBatchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'lecture_sessions',
          filter: `batch_id=eq.${currentBatchId}`,
        },
        (payload) => {
          console.log('Realtime session change:', payload);
          
          if (payload.eventType === 'INSERT') {
            setSessions((prev) => {
              if (prev.some((s) => s.id === payload.new.id)) return prev;
              return [...prev, payload.new].sort((a, b) => a.session_number - b.session_number);
            });
          } else if (payload.eventType === 'UPDATE') {
            setSessions((prev) =>
              prev.map((s) => (s.id === payload.new.id ? payload.new : s))
                .sort((a, b) => a.session_number - b.session_number)
            );
          } else if (payload.eventType === 'DELETE') {
            setSessions((prev) => prev.filter((s) => s.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    // Batch secrets realtime (for live stream updates)
    const secretsChannel = supabase
      .channel(`classroom_secrets_${currentBatchId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'batch_secrets',
          filter: `batch_id=eq.${currentBatchId}`,
        },
        (payload) => {
          console.log('Realtime secrets change:', payload);
          setSecrets(payload.new);
        }
      )
      .subscribe();

    feedChannelRef.current = feedChannel;
    sessionsChannelRef.current = sessionsChannel;
    secretsChannelRef.current = secretsChannel;
  };

  useEffect(() => {
    loadClassroom();
    
    // Cleanup on unmount
    return () => {
      if (feedChannelRef.current) supabase.removeChannel(feedChannelRef.current);
      if (sessionsChannelRef.current) supabase.removeChannel(sessionsChannelRef.current);
      if (secretsChannelRef.current) supabase.removeChannel(secretsChannelRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, user?.id, isAdmin]);

  // Lightweight periodic Single-Device Session Lock check while watching live class
  // Jittered ~3 min interval (README: 3 min jittered) to stay under Supabase Realtime caps
  useEffect(() => {
    if (!user?.id) return;
    const intervalMs = 180000 + Math.floor(Math.random() * 30000); // 3-3.5 min
    const timer = setInterval(() => {
      verifySessionLock(user.id);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [user?.id, verifySessionLock]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" />
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Classroom not found</h1>
        <Link
          to="/dashboard"
          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (!hasAccess) {
    const isExpired = batchExpiry.isExpired;
    const isArchived = batchExpiry.isArchived;

    if (isExpired || isArchived) {
      return (
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6 text-rose-600" />
            </div>
            <h1 className="text-xl font-extrabold text-[#0F172A]">
              {isExpired ? 'Batch Expired' : 'Batch Archived'}
            </h1>
            <p className="text-sm text-slate-600 mt-2">
              This batch has {isExpired ? 'ended' : 'been archived'} and is no longer accessible.
              {isExpired && ' Your access period has ended.'}
            </p>
            <Link
              to="/dashboard"
              className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to My Classroom
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6 text-amber-600" />
          </div>
          <h1 className="text-xl font-extrabold text-[#0F172A]">Classroom Locked</h1>
          <p className="text-sm text-slate-600 mt-2">
            Only students with an approved enrollment for <strong>{batch.title}</strong> can
            access live classes and study notes.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to={`/checkout/${batch.id}`}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
            >
              Enroll Now
            </Link>
            <Link
              to="/dashboard"
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200"
            >
              Check Verification Status
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const announcements = feed.filter((item) => item.type === 'announcement');
  const notes = feed.filter((item) => item.type === 'note');
  const visibleItems = activeTab === 'announcement' ? announcements : activeTab === 'note' ? notes : sessions;
  const { isExpired, isArchived } = batchExpiry;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {(isExpired || isArchived) && (
        <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <div>
            <p className="text-sm font-bold text-rose-800">
              {isExpired ? 'This batch has expired' : 'This batch has been archived'}
            </p>
            <p className="text-xs text-rose-600 mt-0.5">
              {isExpired
                ? 'Your access period has ended. Contact support if you believe this is an error.'
                : 'This batch is no longer active. You can still view past announcements and notes below.'}
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 mb-4">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#4F46E5]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to My Classroom
        </Link>
        <button
          type="button"
          onClick={loadClassroom}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Stream
        </button>
      </div>

      {/* Protected Live Video Player with Dynamic Watermark */}
      <WatermarkedPlayer
        youtubeLiveId={secrets?.youtube_live_id || ''}
        isLiveNow={Boolean(secrets?.is_live_now)}
        studentProfile={profile}
        batchTitle={batch.title}
        scheduleText={batch.schedule_text}
      />

      {/* Built-in Classroom Feed (Replaces WhatsApp Groups) */}
      <div className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="grid grid-cols-3 border-b border-slate-200 bg-[#F8FAFC]">
          <button
            type="button"
            onClick={() => setActiveTab('announcement')}
            className={`flex items-center justify-center gap-2 py-3.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'announcement'
                ? 'border-[#4F46E5] text-[#4F46E5] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span>Updates ({announcements.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('note')}
            className={`flex items-center justify-center gap-2 py-3.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'note'
                ? 'border-[#4F46E5] text-[#4F46E5] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Notes ({notes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('session')}
            className={`flex items-center justify-center gap-2 py-3.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'session'
                ? 'border-[#4F46E5] text-[#4F46E5] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <Video className="w-4 h-4 shrink-0" />
            <span>Sessions ({sessions.length})</span>
          </button>
        </div>

        <div className="p-4 sm:p-6">
          {visibleItems.length === 0 ? (
            <div className="py-10 text-center text-slate-500">
              <p className="text-sm font-semibold text-slate-700">
                {activeTab === 'announcement'
                  ? 'No class updates posted yet.'
                  : activeTab === 'note'
                  ? 'No study notes uploaded yet.'
                  : 'No lecture sessions scheduled yet.'}
              </p>
              <p className="text-xs mt-1">
                {activeTab === 'session'
                  ? 'Your educator will add the daily class schedule here.'
                  : 'All official timings and class PDFs are posted directly here by your educator.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleItems.map((item) => {
                const isSession = item.session_number !== undefined;
                if (isSession) {
                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-[#4F46E5] border border-indigo-200">
                            <PlayCircle className="w-3.5 h-3.5" />
                            Session {item.session_number}
                          </span>
                          <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                            {item.title}
                          </h3>
                          <span className="text-[11px] text-slate-400 font-medium">
                            {item.scheduled_at ? new Date(item.scheduled_at).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            }) : 'TBD'}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.status === 'live' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            item.status === 'completed' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' :
                            item.status === 'cancelled' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                            'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}>
                            {item.status}
                          </span>
                          {item.duration_minutes && (
                            <span className="text-slate-500 flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {item.duration_minutes} min
                            </span>
                          )}
                        </div>

                        {item.description && (
                          <p className="mt-1.5 text-sm text-slate-700 whitespace-pre-line">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {item.youtube_live_id && item.status === 'live' && (
                          <a
                            href={`https://www.youtube.com/watch?v=${item.youtube_live_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#10B981] hover:bg-emerald-600 transition"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            Join Live
                          </a>
                        )}
                        {item.youtube_recording_id && (
                          <a
                            href={`https://www.youtube.com/watch?v=${item.youtube_recording_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 transition"
                          >
                            <Video className="w-3.5 h-3.5" />
                            Watch Recording
                          </a>
                        )}
                        {item.pdf_notes_url && (
                          <a
                            href={item.pdf_notes_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] transition"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            PDF Notes
                          </a>
                        )}
                      </div>
                    </div>
                  );
                }
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                          {item.title}
                        </h3>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {new Date(item.created_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.type === 'announcement'
                            ? 'bg-indigo-50 text-[#4F46E5] border border-indigo-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}>
                          {item.type}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-700 whitespace-pre-line max-w-md sm:max-w-none">
                        {item.content}
                      </p>
                    </div>
                    {item.type === 'note' && item.content && (
                      <a
                        href={item.content}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open PDF
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}