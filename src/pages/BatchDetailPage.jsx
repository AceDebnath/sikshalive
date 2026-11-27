import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Loader2,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { supabase, formatInr } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

export default function BatchDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [batch, setBatch] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openModuleIdx, setOpenModuleIdx] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadBatch() {
      setLoading(true);
      const { data, error } = await supabase
        .from('batches')
        .select('*')
        .eq('slug', slug)
        .maybeSingle();

      if (!active) return;

      if (error || !data) {
        setBatch(null);
        setLoading(false);
        return;
      }

      setBatch(data);

      if (user?.id) {
        const { data: enr } = await supabase
          .from('enrollments')
          .select('id, status')
          .eq('user_id', user.id)
          .eq('batch_id', data.id)
          .maybeSingle();
        if (active) setEnrollment(enr || null);
      } else {
        setEnrollment(null);
      }

      if (active) setLoading(false);
    }

    loadBatch();
    return () => {
      active = false;
    };
  }, [slug, user?.id]);

  const handleEnrollClick = () => {
    if (!batch) return;

    const isExpired = batch.ends_at && new Date(batch.ends_at) < new Date();
    const isArchived = batch.is_archived;
    const isAccessible = !isExpired && !isArchived;

    if (!isAccessible) {
      // Batch is expired or archived - do nothing (button is disabled)
      return;
    }

    if (enrollment?.status === 'approved') {
      navigate(`/classroom/${batch.id}`);
      return;
    }
    if (enrollment?.status === 'pending') {
      navigate('/dashboard');
      return;
    }
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/checkout/${batch.id}`)}`);
      return;
    }
    navigate(`/checkout/${batch.id}`);
  };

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
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Batch not found</h1>
        <p className="text-sm text-slate-600 mt-2">
          This batch may have been unpublished or the link is incorrect.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to All Batches
        </Link>
      </div>
    );
  }

  const syllabusList = Array.isArray(batch.syllabus) ? batch.syllabus : [];

  const isExpired = batch.ends_at && new Date(batch.ends_at) < new Date();
  const isArchived = batch.is_archived;
  const isAccessible = !isExpired && !isArchived;

  const ctaLabel =
    !isAccessible
      ? isExpired
        ? 'Batch Expired — No Longer Available'
        : 'Batch Archived — No Longer Available'
      : enrollment?.status === 'approved'
      ? 'Access Live Classroom'
      : enrollment?.status === 'pending'
      ? 'Verifying UTR — View Status'
      : 'Enroll Now';

  const ctaColor =
    !isAccessible
      ? 'bg-slate-400 cursor-not-allowed'
      : enrollment?.status === 'approved'
      ? 'bg-[#10B981] hover:bg-emerald-600'
      : enrollment?.status === 'pending'
      ? 'bg-amber-500 hover:bg-amber-600'
      : 'bg-[#4F46E5] hover:bg-[#4338CA]';

  return (
    <div className="pb-24 md:pb-12">
      {/* Top Banner */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#4F46E5] mb-4"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Live Batches
          </Link>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Info */}
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-[#4F46E5]">
                  <Radio className="w-3.5 h-3.5" />
                  Live Batch
                </span>
                {enrollment?.status === 'approved' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-[#10B981] border border-emerald-200">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Enrolled
                  </span>
                )}
                {enrollment?.status === 'pending' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                    <Clock className="w-3.5 h-3.5" />
                    Verifying UTR
                  </span>
                )}
                {isExpired && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Expired
                  </span>
                )}
                {isArchived && !isExpired && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    Archived
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold text-[#0F172A] leading-tight">
                {batch.title}
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                {batch.short_description}
              </p>

              {batch.schedule_text && (
                <div className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-semibold text-[#0F172A]">
                  <Calendar className="w-4 h-4 text-[#4F46E5]" />
                  {batch.schedule_text}
                </div>
              )}

              {batch.ends_at && (
                <div className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ${
                  isExpired ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-indigo-50 border-indigo-200 text-indigo-700'
                }">
                  <Calendar className="w-4 h-4" />
                  <span className="text-sm font-semibold">
                    {isExpired ? 'Batch Ended' : 'Access Until'}
                    {' '}
                    {new Date(batch.ends_at).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {isExpired && <AlertTriangle className="w-4 h-4" />}
                </div>
              )}

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { icon: Radio, text: 'Protected Live Classes' },
                  { icon: FileText, text: 'Structured PDF Notes' },
                  { icon: ShieldCheck, text: '0% Fee UPI Checkout' },
                ].map((perk) => {
                  const Icon = perk.icon;
                  return (
                    <div
                      key={perk.text}
                      className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2.5"
                    >
                      <Icon className="w-4 h-4 text-[#4F46E5] shrink-0" />
                      {perk.text}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Desktop Enrollment Card */}
            <div className="lg:col-span-5">
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-md">
                <div className="aspect-video bg-slate-100">
                  {batch.thumbnail_url ? (
                    <img
                      src={batch.thumbnail_url}
                      alt={batch.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-600 to-indigo-800 flex items-center justify-center p-6 text-white font-extrabold text-xl text-center">
                      {batch.title}
                    </div>
                  )}
                </div>

                <div className="p-5 sm:p-6">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Total Batch Fee
                      </span>
                      <span className="text-3xl font-extrabold text-[#0F172A]">
                        {formatInr(batch.price_inr)}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-[#10B981] bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                      No Hidden Fees
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleEnrollClick}
                    className={`mt-5 w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold text-white shadow-sm transition ${ctaColor}`}
                  >
                    {ctaLabel}
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <p className="mt-3 text-center text-xs text-slate-500">
                    Pay via GPay / PhonePe / Paytm UPI QR • Verified in ~15 mins
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Course Breakdown & Syllabus Accordion */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-8">
          {/* About */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h2 className="text-xl font-extrabold text-[#0F172A]">About This Batch</h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line">
              {batch.full_description || batch.short_description}
            </p>
          </div>

          {/* Syllabus Accordion */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-xl font-extrabold text-[#0F172A]">Course Syllabus</h2>
              <span className="text-xs font-semibold text-slate-500">
                {syllabusList.length} {syllabusList.length === 1 ? 'Module' : 'Modules'}
              </span>
            </div>

            {syllabusList.length === 0 ? (
              <p className="text-sm text-slate-500">
                Detailed module schedule will be shared inside the classroom.
              </p>
            ) : (
              <div className="space-y-3">
                {syllabusList.map((mod, idx) => {
                  const isOpen = openModuleIdx === idx;
                  const topics = Array.isArray(mod.topics) ? mod.topics : [];
                  return (
                    <div
                      key={`${mod.module}-${idx}`}
                      className="border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenModuleIdx(isOpen ? -1 : idx)}
                        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left bg-[#F8FAFC] hover:bg-slate-100 transition"
                      >
                        <span className="text-sm sm:text-base font-bold text-[#0F172A]">
                          {mod.module || `Module ${idx + 1}`}
                        </span>
                        <ChevronDown
                          className={`w-5 h-5 text-slate-500 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-[#4F46E5]' : ''
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <ul className="px-4 py-3.5 bg-white space-y-2 border-t border-slate-200">
                          {topics.map((topic, tIdx) => (
                            <li
                              key={`${topic}-${tIdx}`}
                              className="flex items-start gap-2.5 text-sm text-slate-700"
                            >
                              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Classroom Highlights */}
        <div className="lg:col-span-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-lg font-extrabold text-[#0F172A]">What&apos;s Included</h3>
            <ul className="space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>Live interactive classes directly inside your student classroom.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>Official class timings &amp; announcements feed (no noisy WhatsApp groups).</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>Structured PDF notes &amp; practice sheets accessible on mobile and desktop.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>Single-device account protection so your enrollment stays secure.</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Sticky Bottom Enroll Bar (Mobile-First) */}
      {!isArchived && !isExpired && (
        <div className="fixed bottom-0 inset-x-0 z-30 md:hidden bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-[0_-6px_24px_rgba(15,23,42,0.08)]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Batch Fee
              </span>
              <span className="text-lg font-extrabold text-[#0F172A]">
                {formatInr(batch.price_inr)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleEnrollClick}
              className={`flex-1 max-w-[230px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold text-white shadow-sm transition ${ctaColor}`}
            >
              {ctaLabel}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {(isExpired || isArchived) && (
        <div className="fixed bottom-0 inset-x-0 z-30 md:hidden bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-[0_-6px_24px_rgba(15,23,42,0.08)]">
          <div className="flex items-center justify-center gap-3">
            <span className="text-sm font-semibold text-rose-600">
              {isExpired ? 'This batch has expired' : 'This batch has been archived'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
