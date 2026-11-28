import React, { useEffect, useMemo, useState, useCallback, memo, useRef } from 'react';
import {
  Archive,
  Award,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  FileText,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { supabase, formatInr, extractYoutubeId, generateSessionToken } from '../lib/supabase';
import { useToast } from '../context/ToastContext';

const EMPTY_BATCH_FORM = {
  id: null,
  title: '',
  slug: '',
  short_description: '',
  full_description: '',
  price_inr: '',
  thumbnail_url: '',
  schedule_text: '',
  is_published: true,
  is_archived: false,
  ends_at: '',
  syllabusJson: JSON.stringify(
    [
      {
        module: 'Module 1: Core Foundations',
        topics: ['Orientation & Strategy', 'Live Problem Solving'],
      },
    ],
    null,
    2
  ),
};

const EMPTY_SESSION_FORM = {
  id: null,
  title: '',
  description: '',
  session_number: 1,
  scheduled_at: new Date(Date.now() + 86400000).toISOString().slice(0, 16), // Tomorrow
  duration_minutes: 180,
  youtube_live_id: '',
  youtube_recording_id: '',
  status: 'upcoming',
  pdf_notes_url: '',
};

export default function AdminPage() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState('payments'); // 'payments' | 'batches' | 'sessions'
  const [loading, setLoading] = useState(true);

  // Payment Queue State
  const [enrollments, setEnrollments] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending'); // 'pending' | 'approved' | 'rejected' | 'all'
  const [updatingId, setUpdatingId] = useState(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const PAGE_SIZE = 50;

  // Realtime subscription ref
  const enrollmentChannelRef = useRef(null);

  // Batch & Live Manager State
  const [batches, setBatches] = useState([]);
  const [secretsByBatch, setSecretsByBatch] = useState({});
  const [batchForm, setBatchForm] = useState(EMPTY_BATCH_FORM);
  const [savingBatch, setSavingBatch] = useState(false);

  // Announcements & Notes Manager State
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [postType, setPostType] = useState('announcement');
  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState('');
  const [savingPost, setSavingPost] = useState(false);
  const [batchPosts, setBatchPosts] = useState([]);

  // Lecture Sessions Manager State
  const [sessionsBatchId, setSessionsBatchId] = useState('');
  const [sessions, setSessions] = useState([]);
  const [sessionForm, setSessionForm] = useState({ ...EMPTY_SESSION_FORM });
  const [savingSession, setSavingSession] = useState(false);
  const [bulkCreateModal, setBulkCreateModal] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    start_date: new Date().toISOString().slice(0, 10),
    days_of_week: [1, 2, 3, 4, 5, 6], // Mon-Sat
    start_time: '18:00',
    duration_minutes: 180,
    count: 24,
    title_prefix: 'Session',
  });

  // Analytics State
  const [analytics, setAnalytics] = useState({
    totalStudents: 0,
    totalEnrollments: 0,
    pendingVerifications: 0,
    approvedEnrollments: 0,
    rejectedEnrollments: 0,
    totalRevenue: 0,
    activeBatches: 0,
  });

  // Generate certificate number
  const generateCertificateNumber = () => {
    const prefix = 'SL';
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `${prefix}-${timestamp}-${random}`;
  };

  // Create certificate when enrollment is approved
  const createCertificate = async (enrollment) => {
    try {
      const certNumber = generateCertificateNumber();
      const { error } = await supabase.from('certificates').insert({
        user_id: enrollment.profiles?.id || enrollment.user_id,
        batch_id: enrollment.batch_id,
        certificate_number: certNumber,
        criteria_json: { auto_generated: true, approved_at: new Date().toISOString() },
      });

      if (error) {
        console.error('Certificate creation failed:', error);
        showToast('Enrollment approved but certificate generation failed.', 'warning');
      } else {
        showToast('Certificate generated automatically!', 'success');
      }
    } catch (err) {
      console.error('Certificate creation error:', err);
    }
  };

  const loadEnrollments = async (pageNum = 0, append = false) => {
    const from = pageNum * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('enrollments')
      .select(
        `
        id,
        user_id,
        batch_id,
        amount_paid,
        utr_number,
        status,
        created_at,
        profiles ( id, full_name, email, phone ),
        batches ( id, title )
      `
      )
      .order('created_at', { ascending: false });

    if (statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query.range(from, to);

    if (error) {
      showToast(error.message, 'error');
      return;
    }

    if (append) {
      setEnrollments((prev) => [...prev, ...(data || [])]);
    } else {
      setEnrollments(data || []);
    }
    setHasMore((data || []).length === PAGE_SIZE);
  };

  const loadBatchesAndSecrets = async () => {
    const [{ data: batchData }, { data: secretData }] = await Promise.all([
      supabase.from('batches').select('*').order('created_at', { ascending: false }),
      supabase.from('batch_secrets').select('*'),
    ]);

    setBatches(batchData || []);

    const map = {};
    for (const row of secretData || []) {
      map[row.batch_id] = {
        youtube_live_id: row.youtube_live_id || '',
        is_live_now: Boolean(row.is_live_now),
      };
    }
    setSecretsByBatch(map);

    if (!selectedBatchId && batchData && batchData.length > 0) {
      setSelectedBatchId(batchData[0].id);
    }
  };

  const loadAnalytics = async () => {
    const [
      { count: totalStudents },
      { count: totalEnrollments },
      { count: pendingVerifications },
      { count: approvedEnrollments },
      { count: rejectedEnrollments },
      { data: revenueData },
      { count: activeBatches },
    ] = await Promise.all([
      supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'student'),
      supabase.from('enrollments').select('*', { count: 'exact', head: true }),
      supabase.from('enrollments').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('enrollments').select('*', { count: 'exact', head: true }).eq('status', 'approved'),
      supabase.from('enrollments').select('*', { count: 'exact', head: true }).eq('status', 'rejected'),
      supabase.from('enrollments').select('amount_paid').eq('status', 'approved'),
      supabase.from('batches').select('*', { count: 'exact', head: true }).eq('is_published', true).eq('is_archived', false),
    ]);

    const totalRevenue = revenueData?.reduce((sum, e) => sum + (e.amount_paid || 0), 0) || 0;

    setAnalytics({
      totalStudents: totalStudents || 0,
      totalEnrollments: totalEnrollments || 0,
      pendingVerifications: pendingVerifications || 0,
      approvedEnrollments: approvedEnrollments || 0,
      rejectedEnrollments: rejectedEnrollments || 0,
      totalRevenue,
      activeBatches: activeBatches || 0,
    });
  };

  // Setup realtime subscription for enrollments
  const setupRealtimeSubscription = useCallback(() => {
    // Clean up existing subscription
    if (enrollmentChannelRef.current) {
      supabase.removeChannel(enrollmentChannelRef.current);
    }

    const channel = supabase
      .channel('admin_enrollments_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'enrollments',
        },
        (payload) => {
          console.log('Realtime enrollment change:', payload);
          
          if (payload.eventType === 'INSERT') {
            // Fetch the full enrollment with relations
            supabase
              .from('enrollments')
              .select(
                `
                id,
                user_id,
                batch_id,
                amount_paid,
                utr_number,
                status,
                created_at,
                profiles ( id, full_name, email, phone ),
                batches ( id, title )
              `
              )
              .eq('id', payload.new.id)
              .single()
              .then(({ data, error }) => {
                if (!error && data) {
                  setEnrollments((prev) => {
                    // Avoid duplicates
                    if (prev.some((e) => e.id === data.id)) return prev;
                    return [data, ...prev];
                  });
                }
              });
          } else if (payload.eventType === 'UPDATE') {
            // Update the enrollment in local state
            setEnrollments((prev) =>
              prev.map((item) =>
                item.id === payload.new.id
                  ? { ...item, status: payload.new.status, amount_paid: payload.new.amount_paid }
                  : item
              )
            );
            
            // If approved, generate certificate
            if (payload.new.status === 'approved' && payload.old.status === 'pending') {
              // Fetch full enrollment for certificate generation
              supabase
                .from('enrollments')
                .select(
                  `
                  id,
                  user_id,
                  batch_id,
                  amount_paid,
                  utr_number,
                  status,
                  created_at,
                  profiles ( id, full_name, email, phone ),
                  batches ( id, title )
                `
                )
                .eq('id', payload.new.id)
                .single()
                .then(({ data }) => {
                  if (data) createCertificate(data);
                });
            }
          } else if (payload.eventType === 'DELETE') {
            setEnrollments((prev) => prev.filter((e) => e.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    enrollmentChannelRef.current = channel;
  }, [showToast]);

  const loadAllAdminData = async () => {
    setLoading(true);
    await Promise.all([loadEnrollments(0, false), loadBatchesAndSecrets(), loadAnalytics()]);
    setPage(0);
    setLoading(false);
  };

  useEffect(() => {
    loadAllAdminData();
    setupRealtimeSubscription();
    // Cleanup on unmount
    return () => {
      if (enrollmentChannelRef.current) {
        supabase.removeChannel(enrollmentChannelRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupRealtimeSubscription]);

  const loadSessions = async () => {
    if (!sessionsBatchId) {
      setSessions([]);
      return;
    }
    const { data, error } = await supabase
      .from('lecture_sessions')
      .select('*')
      .eq('batch_id', sessionsBatchId)
      .order('session_number', { ascending: true });

    if (error) {
      showToast(error.message, 'error');
    } else {
      setSessions(data || []);
    }
  };

  useEffect(() => {
    if (!selectedBatchId) {
      setBatchPosts([]);
      return;
    }
    supabase
      .from('announcements_and_notes')
      .select('*')
      .eq('batch_id', selectedBatchId)
      .order('created_at', { ascending: false })
      .then(({ data }) => setBatchPosts(data || []));
  }, [selectedBatchId]);

  // Payment Queue Filtering
  const filteredEnrollments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrollments.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.utr_number?.toLowerCase().includes(q) ||
        row.profiles?.full_name?.toLowerCase().includes(q) ||
        row.profiles?.email?.toLowerCase().includes(q) ||
        row.profiles?.phone?.toLowerCase().includes(q) ||
        row.batches?.title?.toLowerCase().includes(q)
      );
    });
  }, [enrollments, searchQuery, statusFilter]);

  const pendingCount = useMemo(
    () => enrollments.filter((e) => e.status === 'pending').length,
    [enrollments]
  );

  const handleUpdateEnrollmentStatus = useCallback(async (enrollmentId, nextStatus) => {
    setUpdatingId(enrollmentId);
    
    // Find the enrollment for potential rollback
    const enrollment = enrollments.find(e => e.id === enrollmentId);
    const previousStatus = enrollment?.status;

    // Optimistic update
    setEnrollments((prev) =>
      prev.map((item) => (item.id === enrollmentId ? { ...item, status: nextStatus } : item))
    );

    const { error } = await supabase
      .from('enrollments')
      .update({ status: nextStatus })
      .eq('id', enrollmentId);

    if (error) {
      // Rollback on error
      setEnrollments((prev) =>
        prev.map((item) => (item.id === enrollmentId ? { ...item, status: previousStatus } : item))
      );
      showToast(error.message || 'Failed to update status.', 'error');
    } else {
      showToast(
        nextStatus === 'approved'
          ? 'Enrollment approved — classroom unlocked for student.'
          : 'Enrollment marked as rejected.',
        nextStatus === 'approved' ? 'success' : 'warning'
      );
      
      // If approved, generate certificate (realtime will also trigger this, but this is faster)
      if (nextStatus === 'approved' && enrollment) {
        createCertificate(enrollment);
      }
    }
    setUpdatingId(null);
  }, [enrollments, showToast]);

  // Memoized row component to prevent re-renders
  const EnrollmentRow = memo(function EnrollmentRow({ row, updatingId, onApprove, onReject }) {
    return (
      <tr key={row.id} className="hover:bg-slate-50/70">
        <td className="py-3.5 px-4">
          <p className="font-bold text-[#0F172A]">
            {row.profiles?.full_name || 'Unknown'}
          </p>
          <p className="text-xs text-slate-500">{row.profiles?.email}</p>
          <p className="text-xs font-mono text-slate-600">{row.profiles?.phone}</p>
        </td>
        <td className="py-3.5 px-4">
          <p className="font-semibold text-[#0F172A] max-w-[220px] truncate">
            {row.batches?.title}
          </p>
          <p className="text-xs font-bold text-[#4F46E5]">
            {formatInr(row.amount_paid)}
          </p>
        </td>
        <td className="py-3.5 px-4 font-mono font-bold text-[#0F172A]">
          {row.utr_number}
        </td>
        <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
          {new Date(row.created_at).toLocaleString('en-IN', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </td>
        <td className="py-3.5 px-4">
          <span
            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${
              row.status === 'approved'
                ? 'bg-emerald-50 text-[#10B981] border border-emerald-200'
                : row.status === 'pending'
                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {row.status}
          </span>
        </td>
        <td className="py-3.5 px-4 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              disabled={updatingId === row.id || row.status === 'approved'}
              onClick={() => onApprove(row.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-[#10B981] hover:bg-emerald-600 disabled:opacity-40 transition"
            >
              <Check className="w-3.5 h-3.5" />
              Approve
            </button>
            <button
              type="button"
              disabled={updatingId === row.id || row.status === 'rejected'}
              onClick={() => onReject(row.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-40 transition"
            >
              <X className="w-3.5 h-3.5" />
              Reject
            </button>
          </div>
        </td>
      </tr>
    );
  });

  // ... rest of the component (handleEditBatch, handleSaveBatch, etc.) remains the same
  // I'll include the key handlers that changed

  const handleEditBatch = (batch) => {
    setBatchForm({
      id: batch.id,
      title: batch.title || '',
      slug: batch.slug || '',
      short_description: batch.short_description || '',
      full_description: batch.full_description || '',
      price_inr: String(batch.price_inr ?? ''),
      thumbnail_url: batch.thumbnail_url || '',
      schedule_text: batch.schedule_text || '',
      is_published: Boolean(batch.is_published),
      is_archived: Boolean(batch.is_archived),
      ends_at: batch.ends_at ? new Date(batch.ends_at).toISOString().slice(0, 16) : '',
      syllabusJson: JSON.stringify(batch.syllabus || [], null, 2),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveBatch = async (e) => {
    e.preventDefault();
    let parsedSyllabus = [];
    try {
      parsedSyllabus = JSON.parse(batchForm.syllabusJson || '[]');
      if (!Array.isArray(parsedSyllabus)) throw new Error('Syllabus must be a JSON array.');
    } catch (err) {
      showToast(`Invalid Syllabus JSON: ${err.message}`, 'error');
      return;
    }

    const generatedSlug =
      batchForm.slug.trim() ||
      batchForm.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

    const payload = {
      title: batchForm.title.trim(),
      slug: generatedSlug,
      short_description: batchForm.short_description.trim(),
      full_description: batchForm.full_description.trim(),
      price_inr: Number(batchForm.price_inr) || 0,
      thumbnail_url: batchForm.thumbnail_url.trim() || null,
      schedule_text: batchForm.schedule_text.trim() || null,
      is_published: Boolean(batchForm.is_published),
      is_archived: Boolean(batchForm.is_archived),
      ends_at: batchForm.ends_at || null,
      syllabus: parsedSyllabus,
    };

    setSavingBatch(true);
    try {
      if (batchForm.id) {
        const { error } = await supabase
          .from('batches')
          .update(payload)
          .eq('id', batchForm.id);
        if (error) throw error;
        showToast('Batch updated successfully.', 'success');
      } else {
        const { error } = await supabase.from('batches').insert(payload);
        if (error) throw error;
        showToast('New batch created successfully.', 'success');
      }
      setBatchForm(EMPTY_BATCH_FORM);
      await loadBatchesAndSecrets();
    } catch (err) {
      showToast(err.message || 'Could not save batch.', 'error');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleSaveStreamSecret = async (batchId) => {
    const draft = secretsByBatch[batchId] || { youtube_live_id: '', is_live_now: false };
    const cleanId = extractYoutubeId(draft.youtube_live_id);

    if (cleanId && cleanId.length !== 11) {
      showToast(
        'Please enter a valid 11-character YouTube Video ID (or paste a full YouTube link).',
        'error'
      );
      return;
    }

    const { error } = await supabase.from('batch_secrets').upsert(
      {
        batch_id: batchId,
        youtube_live_id: cleanId || null,
        is_live_now: Boolean(draft.is_live_now),
      },
      { onConflict: 'batch_id' }
    );

    if (error) {
      showToast(error.message || 'Failed to update live class stream.', 'error');
    } else {
      setSecretsByBatch((prev) => ({
        ...prev,
        [batchId]: { youtube_live_id: cleanId, is_live_now: Boolean(draft.is_live_now) },
      }));
      showToast('Live stream settings saved.', 'success');
    }
  };

  const handleArchiveBatch = async (batchId, currentArchivedStatus) => {
    const { error } = await supabase
      .from('batches')
      .update({ is_archived: !currentArchivedStatus })
      .eq('id', batchId);

    if (error) {
      showToast(error.message || 'Failed to update archive status.', 'error');
    } else {
      setBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, is_archived: !currentArchivedStatus } : b))
      );
      showToast(
        currentArchivedStatus ? 'Batch restored successfully.' : 'Batch archived successfully.',
        'success'
      );
    }
  };

  const handleSetEndDate = async (batchId, endsAtValue) => {
    const { error } = await supabase
      .from('batches')
      .update({ ends_at: endsAtValue || null })
      .eq('id', batchId);

    if (error) {
      showToast(error.message || 'Failed to set end date.', 'error');
    } else {
      setBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, ends_at: endsAtValue || null } : b))
      );
      showToast(endsAtValue ? 'Batch end date updated.' : 'Batch end date removed.', 'success');
    }
  };

  const handleDeleteBatch = async (batchId) => {
    if (!window.confirm('PERMANENTLY DELETE this batch? This cannot be undone. All enrollments, secrets, announcements, and notes will be deleted.')) {
      return;
    }
    if (!window.confirm('Type "DELETE" in the next prompt to confirm.')) {
      return;
    }
    const confirmText = window.prompt('Type DELETE to confirm permanent deletion:');
    if (confirmText !== 'DELETE') {
      showToast('Deletion cancelled.', 'info');
      return;
    }

    const { error } = await supabase.from('batches').delete().eq('id', batchId);

    if (error) {
      showToast(error.message || 'Failed to delete batch.', 'error');
    } else {
      setBatches((prev) => prev.filter((b) => b.id !== batchId));
      setSecretsByBatch((prev) => {
        const next = { ...prev };
        delete next[batchId];
        return next;
      });
      showToast('Batch permanently deleted.', 'success');
    }
  };

  // ===== LECTURE SESSIONS HANDLERS =====
  const handleEditSession = (session) => {
    setSessionForm({
      id: session.id,
      title: session.title || '',
      description: session.description || '',
      session_number: session.session_number,
      scheduled_at: session.scheduled_at ? new Date(session.scheduled_at).toISOString().slice(0, 16) : '',
      duration_minutes: session.duration_minutes,
      youtube_live_id: session.youtube_live_id || '',
      youtube_recording_id: session.youtube_recording_id || '',
      status: session.status,
      pdf_notes_url: session.pdf_notes_url || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveSession = async (e) => {
    e.preventDefault();
    setSavingSession(true);
    try {
      const payload = {
        batch_id: sessionsBatchId,
        title: sessionForm.title.trim(),
        description: sessionForm.description.trim() || null,
        session_number: Number(sessionForm.session_number),
        scheduled_at: sessionForm.scheduled_at,
        duration_minutes: Number(sessionForm.duration_minutes) || 180,
        youtube_live_id: sessionForm.youtube_live_id.trim() || null,
        youtube_recording_id: sessionForm.youtube_recording_id.trim() || null,
        status: sessionForm.status,
        pdf_notes_url: sessionForm.pdf_notes_url.trim() || null,
      };

      if (sessionForm.id) {
        const { error } = await supabase
          .from('lecture_sessions')
          .update(payload)
          .eq('id', sessionForm.id);
        if (error) throw error;
        showToast('Session updated.', 'success');
      } else {
        const { error } = await supabase.from('lecture_sessions').insert(payload);
        if (error) throw error;
        showToast('Session created.', 'success');
      }
      setSessionForm({ ...EMPTY_SESSION_FORM });
      await loadSessions();
    } catch (err) {
      showToast(err.message || 'Could not save session.', 'error');
    } finally {
      setSavingSession(false);
    }
  };

  const handleDeleteSession = async (sessionId) => {
    if (!window.confirm('Delete this session?')) return;
    const { error } = await supabase.from('lecture_sessions').delete().eq('id', sessionId);
    if (error) {
      showToast(error.message, 'error');
    } else {
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      showToast('Session deleted.', 'success');
    }
  };

  const handleBulkCreateSessions = async (e) => {
    e.preventDefault();
    setBulkCreateModal(false);
    setSavingSession(true);
    try {
      const { start_date, days_of_week, start_time, duration_minutes, count, title_prefix } = bulkForm;
      const sessionsToInsert = [];
      let currentDate = new Date(start_date);
      let sessionNum = 1;
      let created = 0;

      while (created < count) {
        const day = currentDate.getDay(); // 0=Sun, 1=Mon...
        if (days_of_week.includes(day)) {
          const scheduled = new Date(currentDate);
          const [hh, mm] = start_time.split(':').map(Number);
          scheduled.setHours(hh, mm, 0, 0);

          sessionsToInsert.push({
            batch_id: sessionsBatchId,
            title: `${title_prefix} ${sessionNum}`,
            session_number: sessionNum,
            scheduled_at: scheduled.toISOString(),
            duration_minutes: Number(duration_minutes),
            status: 'upcoming',
          });
          sessionNum++;
          created++;
        }
        currentDate.setDate(currentDate.getDate() + 1);
      }

      const { error } = await supabase.from('lecture_sessions').insert(sessionsToInsert);
      if (error) throw error;
      showToast(`${created} sessions created.`, 'success');
      await loadSessions();
    } catch (err) {
      showToast(err.message || 'Bulk create failed.', 'error');
    } finally {
      setSavingSession(false);
    }
  };

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!selectedBatchId || !postTitle.trim() || !postContent.trim()) return;

    setSavingPost(true);
    const { data, error } = await supabase
      .from('announcements_and_notes')
      .insert({
        batch_id: selectedBatchId,
        type: postType,
        title: postTitle.trim(),
        content: postContent.trim(),
      })
      .select()
      .single();

    if (error) {
      showToast(error.message || 'Could not publish update.', 'error');
    } else {
      setBatchPosts((prev) => [data, ...prev]);
      setPostTitle('');
      setPostContent('');
      showToast(
        postType === 'announcement' ? 'Announcement posted to classroom.' : 'PDF note published.',
        'success'
      );
    }
    setSavingPost(false);
  };

  const handleDeletePost = async (postId) => {
    const { error } = await supabase.from('announcements_and_notes').delete().eq('id', postId);
    if (!error) {
      setBatchPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast('Item removed.', 'info');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4F46E5]">
            <ShieldCheck className="w-4 h-4" />
            Admin Console
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
            Payments & Live Batch Manager
          </h1>
        </div>
        <button
          type="button"
          onClick={loadAllAdminData}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Reload Data
        </button>
      </div>

      {/* Analytics Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Total Revenue', value: formatInr(analytics.totalRevenue), icon: TrendingUp, color: 'text-emerald-600', bg: 'bg-emerald-50' },
          { label: 'Active Students', value: analytics.totalStudents, icon: Users, color: 'text-indigo-600', bg: 'bg-indigo-50' },
          { label: 'Pending UTRs', value: analytics.pendingVerifications, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50' },
          { label: 'Active Batches', value: analytics.activeBatches, icon: ShieldCheck, color: 'text-rose-600', bg: 'bg-rose-50' },
        ].map((stat) => (
          <div key={stat.label} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-xl ${stat.bg}`}>
                <stat.icon className={`w-5 h-5 ${stat.color}`} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{stat.label}</p>
                <p className="text-lg font-extrabold text-[#0F172A]">{stat.value}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Main Section Tabs */}
      <div className="flex gap-2 border-b border-slate-200 mb-6">
        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`px-4 py-2.5 text-sm font-bold border-b-2 transition ${
            activeTab === 'payments'
              ? 'border-[#4F46E5] text-[#4F46E5]'
              : 'border-transparent text-slate-500 hover:text-[#0F172A]'
          }`}
        >
          Pending Payments Queue
          {pendingCount > 0 && (
            <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-800">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('batches')}
          className={`px-4 py-2.5 text-sm font-bold border-b-2 transition ${
            activeTab === 'batches'
              ? 'border-[#4F46E5] text-[#4F46E5]'
              : 'border-transparent text-slate-500 hover:text-[#0F172A]'
          }`}
        >
          Batch & Live Class Manager
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('sessions'); loadSessions(); }}
          className={`px-4 py-2.5 text-sm font-bold border-b-2 transition ${
            activeTab === 'sessions'
              ? 'border-[#4F46E5] text-[#4F46E5]'
              : 'border-transparent text-slate-500 hover:text-[#0F172A]'
          }`}
        >
          Lecture Sessions
          <Calendar className="w-3.5 h-3.5 ml-1" />
        </button>
      </div>

      {loading ? (
        <div className="min-h-[40vh] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" />
        </div>
      ) : activeTab === 'payments' ? (
        /* ==================== TAB 1: PENDING PAYMENTS QUEUE ==================== */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col md:flex-row gap-3 md:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by UTR, student name, email, phone, or batch..."
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white focus:border-[#4F46E5] outline-none text-sm"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {['pending', 'approved', 'rejected', 'all'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(0); // Reset pagination when filter changes
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition ${
                    statusFilter === st
                      ? 'bg-[#4F46E5] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredEnrollments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No enrollment records match the current filter.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4 font-bold">Student</th>
                      <th className="py-3 px-4 font-bold">Batch & Fee</th>
                      <th className="py-3 px-4 font-bold">UTR Number</th>
                      <th className="py-3 px-4 font-bold">Timestamp</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredEnrollments.map((row) => (
                      <EnrollmentRow
                        key={row.id}
                        row={row}
                        updatingId={updatingId}
                        onApprove={handleUpdateEnrollmentStatus}
                        onReject={handleUpdateEnrollmentStatus}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              {hasMore && (
                <div className="p-4 border-t border-slate-200 text-center">
                  <button
                    type="button"
                    onClick={() => loadEnrollments(page + 1, true)}
                    disabled={loading}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-[#4F46E5] bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 transition"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Load More ({enrollments.length} loaded)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : activeTab === 'batches' ? (
        /* ==================== TAB 2: BATCH & LIVE CLASS MANAGER ==================== */
        <div className="space-y-8">
          {/* Live Stream Control Center per Batch */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-[#0F172A] mb-1">
              Live Stream Control (YouTube Live ID & LIVE NOW Toggle)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Paste an 11-character YouTube video ID or any YouTube Live URL. Stored privately in{' '}
              <code>batch_secrets</code> (visible only to approved students).
            </p>

            <div className="space-y-3">
              {batches.map((b) => {
                const secret = secretsByBatch[b.id] || {
                  youtube_live_id: '',
                  is_live_now: false,
                };
                const isExpired = b.ends_at && new Date(b.ends_at) < new Date();
                return (
                  <div
                    key={b.id}
                    className={`p-4 rounded-xl border border-slate-200 flex flex-col lg:flex-row lg:items-center gap-3 justify-between ${
                      b.is_archived ? 'bg-slate-100 border-slate-300 opacity-60' : 'bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-sm text-[#0F172A] truncate">{b.title}</p>
                        {secret.is_live_now && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#10B981] text-white">
                            LIVE NOW
                          </span>
                        )}
                        {b.is_archived && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500 text-white">
                            ARCHIVED
                          </span>
                        )}
                        {isExpired && !b.is_archived && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                            EXPIRED
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                        <span>{formatInr(b.price_inr)} &#8226; /{b.slug}</span>
                        {b.ends_at && (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            isExpired ? 'bg-rose-50 text-rose-700' : 'bg-indigo-50 text-indigo-700'
                          }`}>
                            Ends: {new Date(b.ends_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={secret.youtube_live_id}
                        onChange={(e) =>
                          setSecretsByBatch((prev) => ({
                            ...prev,
                            [b.id]: { ...secret, youtube_live_id: e.target.value },
                          }))
                        }
                        placeholder="YouTube ID (11 chars) or URL"
                        className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono w-56 outline-none focus:border-[#4F46E5]"
                      />

                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={secret.is_live_now}
                          onChange={(e) =>
                            setSecretsByBatch((prev) => ({
                              ...prev,
                              [b.id]: { ...secret, is_live_now: e.target.checked },
                            }))
                          }
                          className="accent-[#10B981] w-4 h-4"
                        />
                        <Radio className="w-3.5 h-3.5 text-[#10B981]" />
                        Live Now
                      </label>

                      <button
                        type="button"
                        onClick={() => handleSaveStreamSecret(b.id)}
                        className="px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
                      >
                        Save Stream
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEditBatch(b)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Batch
                      </button>

                      <button
                        type="button"
                        onClick={() => handleArchiveBatch(b.id, b.is_archived)}
                        className={`inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold ${
                          b.is_archived
                            ? 'text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100'
                            : 'text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <Archive className="w-3.5 h-3.5" />
                        {b.is_archived ? 'Restore' : 'Archive'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteBatch(b.id)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>

                      <input
                        type="datetime-local"
                        value={b.ends_at ? new Date(b.ends_at).toISOString().slice(0, 16) : ''}
                        onChange={(e) => handleSetEndDate(b.id, e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs w-44 outline-none focus:border-[#4F46E5]"
                        title="Set batch expiry date (students lose access after this)"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Create / Edit Batch Form */}
            <form
              onSubmit={handleSaveBatch}
              className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-[#0F172A]">
                  {batchForm.id ? 'Edit Batch' : 'Create New Batch'}
                </h2>
                {batchForm.id && (
                  <button
                    type="button"
                    onClick={() => setBatchForm(EMPTY_BATCH_FORM)}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Batch Title</label>
                  <input
                    type="text"
                    required
                    value={batchForm.title}
                    onChange={(e) => setBatchForm({ ...batchForm, title: e.target.value })}
                    placeholder="Lakshya JEE 2027 Live"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    URL Slug (auto if blank)
                  </label>
                  <input
                    type="text"
                    value={batchForm.slug}
                    onChange={(e) => setBatchForm({ ...batchForm, slug: e.target.value })}
                    placeholder="lakshya-jee-2027"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Price (INR)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={batchForm.price_inr}
                    onChange={(e) => setBatchForm({ ...batchForm, price_inr: e.target.value })}
                    placeholder="2999"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Schedule Text
                  </label>
                  <input
                    type="text"
                    value={batchForm.schedule_text}
                    onChange={(e) => setBatchForm({ ...batchForm, schedule_text: e.target.value })}
                    placeholder="Mon&#8211;Sat &#8226; 6:00 PM IST"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Batch End Date (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={batchForm.ends_at || ''}
                    onChange={(e) => setBatchForm({ ...batchForm, ends_at: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Archive Status
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchForm.is_archived}
                      onChange={(e) => setBatchForm({ ...batchForm, is_archived: e.target.checked })}
                      className="accent-[#4F46E5] w-4 h-4"
                    />
                    Archive this batch (hide from students)
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Thumbnail Image URL
                </label>
                <input
                  type="url"
                  value={batchForm.thumbnail_url}
                  onChange={(e) => setBatchForm({ ...batchForm, thumbnail_url: e.target.value })}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Short Description
                </label>
                <input
                  type="text"
                  required
                  value={batchForm.short_description}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, short_description: e.target.value })
                  }
                  placeholder="One-line summary shown on catalog cards"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Full Description
                </label>
                <textarea
                  rows={3}
                  value={batchForm.full_description}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, full_description: e.target.value })
                  }
                  placeholder="Detailed batch overview for the /batch/:slug page"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Syllabus JSON (Array of &lcub; module, topics[] &rcub;)
                </label>
                <textarea
                  rows={5}
                  value={batchForm.syllabusJson}
                  onChange={(e) => setBatchForm({ ...batchForm, syllabusJson: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono outline-none focus:border-[#4F46E5]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={batchForm.is_published}
                  onChange={(e) => setBatchForm({ ...batchForm, is_published: e.target.checked })}
                  className="accent-[#4F46E5] w-4 h-4"
                />
                Publish batch on Home catalog
              </label>

              <button
                type="submit"
                disabled={savingBatch}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50"
              >
                {savingBatch ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {batchForm.id ? 'Update Batch' : 'Create Batch'}
              </button>
            </form>

            {/* Announcements & Notes Publisher */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="text-lg font-extrabold text-[#0F172A]">
                Post Classroom Update / PDF Note
              </h2>

              <form onSubmit={handleCreatePost} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Select Batch</label>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white outline-none focus:border-[#4F46E5]"
                  >
                    {batches
                      .filter((b) => !b.is_archived)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} {b.is_published ? '' : '(Draft)'}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPostType('announcement')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold border ${
                      postType === 'announcement'
                        ? 'bg-indigo-50 border-[#4F46E5] text-[#4F46E5]'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Announcement
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostType('note')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold border ${
                      postType === 'note'
                        ? 'bg-indigo-50 border-[#4F46E5] text-[#4F46E5]'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    PDF Note Link
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder={
                      postType === 'announcement'
                        ? 'Tomorrow Class Rescheduled to 7:00 PM'
                        : 'Lecture 04 &#8212; Electrostatics Annotated Notes PDF'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {postType === 'announcement'
                      ? 'Announcement Message'
                      : 'View-Only Google Drive PDF URL'}
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={postContent}
                    onChange={(e) => setPostContent(e.target.value)}
                    placeholder={
                      postType === 'announcement'
                        ? 'Write update details for enrolled students...'
                        : 'https://drive.google.com/file/d/.../view'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingPost || !selectedBatchId}
                  className="w-full py-2.5 rounded-xl text-sm font-bold text-white bg-[#10B981] hover:bg-emerald-600 disabled:opacity-50"
                >
                  {savingPost ? 'Publishing...' : 'Publish to Classroom'}
                </button>
              </form>

              {/* Recent Posts for Selected Batch */}
              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2.5">
                  Published Items ({batchPosts.length})
                </p>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {batchPosts.map((post) => (
                    <div
                      key={post.id}
                      className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase text-[#4F46E5]">
                          {post.type}
                        </span>
                        <p className="text-xs font-bold text-[#0F172A] truncate">{post.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                        aria-label="Delete item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ==================== TAB 3: LECTURE SESSIONS ==================== */
        <div className="space-y-8">
          {/* Lecture Sessions Manager */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-[#0F172A] mb-1">
              Lecture Sessions Manager
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Manage daily class schedule, recordings, and materials for each batch. Sessions appear in student classroom.
            </p>

            <div className="mb-4">
              <label className="block text-xs font-bold text-slate-600 mb-1">Select Batch</label>
              <select
                value={sessionsBatchId}
                onChange={(e) => {
                  setSessionsBatchId(e.target.value);
                  setSessionForm({ ...EMPTY_SESSION_FORM });
                }}
                className="w-full sm:w-64 px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white outline-none focus:border-[#4F46E5]"
              >
                <option value="">Select a batch...</option>
                {batches
                  .filter((b) => !b.is_archived)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
              </select>
            </div>

            {/* Bulk Create Button */}
            <button
              type="button"
              onClick={() => setBulkCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 mb-4"
            >
              <Plus className="w-3.5 h-3.5" />
              Bulk Create Sessions
            </button>

            {/* Session Form */}
            <form onSubmit={handleSaveSession} className="space-y-4 mb-6 p-4 bg-[#F8FAFC] rounded-xl border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-extrabold text-[#0F172A]">
                  {sessionForm.id ? 'Edit Session' : 'Create New Session'}
                </h3>
                {sessionForm.id && (
                  <button
                    type="button"
                    onClick={() => setSessionForm({ ...EMPTY_SESSION_FORM })}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600"
                  >
                    Clear Form
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Session Title</label>
                  <input
                    type="text"
                    required
                    value={sessionForm.title}
                    onChange={(e) => setSessionForm({ ...sessionForm, title: e.target.value })}
                    placeholder="Lecture 05 - Electrostatics"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Session Number</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={sessionForm.session_number}
                    onChange={(e) => setSessionForm({ ...sessionForm, session_number: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Scheduled At</label>
                  <input
                    type="datetime-local"
                    value={sessionForm.scheduled_at}
                    onChange={(e) => setSessionForm({ ...sessionForm, scheduled_at: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Duration (minutes)</label>
                  <input
                    type="number"
                    min="1"
                    value={sessionForm.duration_minutes}
                    onChange={(e) => setSessionForm({ ...sessionForm, duration_minutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">YouTube Live ID</label>
                  <input
                    type="text"
                    value={sessionForm.youtube_live_id}
                    onChange={(e) => setSessionForm({ ...sessionForm, youtube_live_id: e.target.value })}
                    placeholder="11-char ID or YouTube URL"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono outline-none focus:border-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">YouTube Recording ID</label>
                  <input
                    type="text"
                    value={sessionForm.youtube_recording_id}
                    onChange={(e) => setSessionForm({ ...sessionForm, youtube_recording_id: e.target.value })}
                    placeholder="11-char ID or YouTube URL"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Status</label>
                  <select
                    value={sessionForm.status}
                    onChange={(e) => setSessionForm({ ...sessionForm, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="live">Live Now</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">PDF Notes URL</label>
                  <input
                    type="url"
                    value={sessionForm.pdf_notes_url}
                    onChange={(e) => setSessionForm({ ...sessionForm, pdf_notes_url: e.target.value })}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={sessionForm.description}
                  onChange={(e) => setSessionForm({ ...sessionForm, description: e.target.value })}
                  placeholder="Optional session description..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                />
              </div>

              <button
                type="submit"
                disabled={savingSession || !sessionsBatchId}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50"
              >
                {savingSession ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {sessionForm.id ? 'Update Session' : 'Create Session'}
              </button>
            </form>

            {/* Sessions List */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4 font-bold">#</th>
                    <th className="py-3 px-4 font-bold">Title</th>
                    <th className="py-3 px-4 font-bold">Scheduled</th>
                    <th className="py-3 px-4 font-bold">Duration</th>
                    <th className="py-3 px-4 font-bold">Status</th>
                    <th className="py-3 px-4 font-bold">Live ID</th>
                    <th className="py-3 px-4 font-bold">Recording</th>
                    <th className="py-3 px-4 font-bold">PDF</th>
                    <th className="py-3 px-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {sessions.map((session) => (
                    <tr key={session.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#4F46E5]">{session.session_number}</td>
                      <td className="py-3.5 px-4 font-semibold text-[#0F172A] max-w-xs truncate">{session.title}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {session.scheduled_at ? new Date(session.scheduled_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500">{session.duration_minutes} min</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                            session.status === 'live' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            session.status === 'completed' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' :
                            session.status === 'cancelled' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                            'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {session.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-600 max-w-[120px] truncate">
                        {session.youtube_live_id || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-600 max-w-[120px] truncate">
                        {session.youtube_recording_id || '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        {session.pdf_notes_url ? (
                          <a href={session.pdf_notes_url} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-600 hover:underline">
                            View PDF
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditSession(session)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSession(session.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {sessions.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                        No sessions yet. Select a batch and create sessions above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bulk Create Modal */}
          {bulkCreateModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
              <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
                <h3 className="text-lg font-extrabold text-[#0F172A]">Bulk Create Sessions</h3>
                <p className="text-xs text-slate-500">Creates sequential sessions on selected days of the week.</p>
                <form onSubmit={handleBulkCreateSessions} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Start Date</label>
                    <input
                      type="date"
                      value={bulkForm.start_date}
                      onChange={(e) => setBulkForm({ ...bulkForm, start_date: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Days of Week (1=Mon, 7=Sun)</label>
                    <div className="flex flex-wrap gap-1">
                      {[1,2,3,4,5,6,7].map(d => (
                        <label key={d} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-50 border border-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bulkForm.days_of_week.includes(d)}
                            onChange={(e) => setBulkForm({
                              ...bulkForm,
                              days_of_week: e.target.checked
                                ? [...bulkForm.days_of_week, d]
                                : bulkForm.days_of_week.filter(x => x !== d)
                            })}
                            className="accent-[#4F46E5] w-3.5 h-3.5"
                          />
                          <span className="text-xs font-medium">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d-1]}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Start Time</label>
                      <input
                        type="time"
                        value={bulkForm.start_time}
                        onChange={(e) => setBulkForm({ ...bulkForm, start_time: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Duration (min)</label>
                      <input
                        type="number"
                        value={bulkForm.duration_minutes}
                        onChange={(e) => setBulkForm({ ...bulkForm, duration_minutes: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Count</label>
                      <input
                        type="number"
                        min="1"
                        value={bulkForm.count}
                        onChange={(e) => setBulkForm({ ...bulkForm, count: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Title Prefix</label>
                      <input
                        type="text"
                        value={bulkForm.title_prefix}
                        onChange={(e) => setBulkForm({ ...bulkForm, title_prefix: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-[#4F46E5]"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setBulkCreateModal(false)}
                      className="flex-1 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingSession}
                      className="flex-1 px-3 py-2 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      {savingSession ? 'Creating...' : 'Create Sessions'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}