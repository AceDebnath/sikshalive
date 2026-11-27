import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Copy,
  Check,
  Smartphone,
  ShieldCheck,
  AlertCircle,
  Loader2,
  IndianRupee,
  ArrowRight,
} from 'lucide-react';
import { supabase, APP_CONFIG, formatInr } from '../lib/supabase';
import { useToast } from '../context/ToastContext';

export default function UpiQrCheckout({ batch, user, existingEnrollment, onSuccess }) {
  const { showToast } = useToast();
  const [utr, setUtr] = useState('');
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const upiUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: APP_CONFIG.merchantUpiId,
      pn: APP_CONFIG.academyName,
      am: String(batch.price_inr),
      cu: 'INR',
      tn: batch.slug,
    });
    return `upi://pay?${params.toString()}`;
  }, [batch.price_inr, batch.slug]);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(APP_CONFIG.merchantUpiId);
      setCopied(true);
      showToast('UPI ID copied to clipboard.', 'success', 2500);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast('Could not copy automatically. Please copy the UPI ID manually.', 'warning');
    }
  };

  /**
   * Optional automated UPI Gateway handler (POST /api/v1/orders via Supabase Edge Function).
   * Enabled only when VITE_USE_UPI_GATEWAY=true.
   */
  const createGatewayOrderIfEnabled = async () => {
    if (!APP_CONFIG.useUpiGateway) return null;

    const { data, error } = await supabase.functions.invoke('create-upi-order', {
      body: {
        endpoint: '/api/v1/orders',
        batch_id: batch.id,
        batch_slug: batch.slug,
        amount_inr: batch.price_inr,
        user_id: user.id,
      },
    });

    if (error) {
      throw new Error(error.message || 'UPI Gateway order creation failed.');
    }
    return data?.order_id || null;
  };

  const handleSubmitUtr = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanUtr = utr.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setErrorMsg('Please enter a valid 10-22 character UPI UTR / Reference Number (alphanumeric).');
      return;
    }

    setSubmitting(true);
    try {
      const gatewayOrderId = await createGatewayOrderIfEnabled();

      // If student had a rejected enrollment, let them resubmit a new UTR
      if (existingEnrollment && existingEnrollment.status === 'rejected') {
        const { error } = await supabase
          .from('enrollments')
          .update({
            utr_number: cleanUtr,
            payment_gateway_order_id: gatewayOrderId,
            status: 'pending',
          })
          .eq('id', existingEnrollment.id)
          .eq('user_id', user.id);

        if (error) throw error;
      } else {
        const { error } = await supabase.from('enrollments').insert({
          user_id: user.id,
          batch_id: batch.id,
          amount_paid: batch.price_inr,
          utr_number: cleanUtr,
          payment_gateway_order_id: gatewayOrderId,
          status: 'pending',
        });

        if (error) throw error;
      }

      showToast(
        'UTR submitted! Verification usually takes 15 minutes.',
        'success',
        5000
      );
      if (onSuccess) onSuccess();
    } catch (err) {
      const msg = err?.message || '';
      if (err?.code === '23505' || msg.includes('duplicate key')) {
        if (msg.includes('utr_number')) {
          setErrorMsg(
            'This UTR number has already been submitted by another enrollment. Please double-check your 12-digit UPI Reference Number.'
          );
        } else if (msg.includes('enrollments_user_batch_unique')) {
          setErrorMsg('You have already submitted an enrollment request for this batch.');
        } else {
          setErrorMsg('Duplicate payment reference detected. Please verify your UTR number.');
        }
      } else {
        setErrorMsg(msg || 'Could not submit your UTR. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Dynamic UPI QR Code Card */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#10B981] bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            <IndianRupee className="w-3.5 h-3.5" />
            0% Payment Fee
          </span>
          <span className="text-xs font-semibold text-slate-500">Step 1 of 2</span>
        </div>

        <h2 className="text-lg font-extrabold text-[#0F172A]">
          Scan &amp; Pay {formatInr(batch.price_inr)} via any UPI App
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          Works with GPay, PhonePe, Paytm, BHIM, and Amazon Pay.
        </p>

        {/* QR Container */}
        <div className="mt-5 flex flex-col items-center justify-center bg-[#F8FAFC] border border-slate-200 rounded-2xl p-6">
          <div className="bg-white p-3.5 rounded-xl shadow-sm border border-slate-200">
            <QRCodeSVG
              value={upiUri}
              size={200}
              level="M"
              includeMargin={false}
              bgColor="#FFFFFF"
              fgColor="#0F172A"
            />
          </div>
          <p className="mt-3 text-sm font-bold text-[#0F172A]">
            Payable: {formatInr(batch.price_inr)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Merchant: {APP_CONFIG.academyName}
          </p>

          {/* UPI ID Copy Pill */}
          <div className="mt-4 w-full flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                UPI ID
              </span>
              <span className="block text-xs sm:text-sm font-mono font-semibold text-[#0F172A] truncate">
                {APP_CONFIG.merchantUpiId}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyUpi}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-[#4F46E5] hover:bg-indigo-100 transition shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          {/* Mobile Deep-Link Button */}
          <a
            href={upiUri}
            className="mt-3 w-full sm:hidden inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] transition"
          >
            <Smartphone className="w-4 h-4" />
            Open UPI App to Pay {formatInr(batch.price_inr)}
          </a>
        </div>
      </div>

      {/* Right: UTR Verification Form */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4F46E5] bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            Instant Submission
          </span>
          <span className="text-xs font-semibold text-slate-500">Step 2 of 2</span>
        </div>

        <h2 className="text-lg font-extrabold text-[#0F172A]">
          Submit 12-Digit UPI UTR / Reference No.
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          After paying, copy the 12-digit UTR / UPI Transaction Reference ID from your payment
          receipt and paste it below.
        </p>

        <form onSubmit={handleSubmitUtr} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="utr-input"
              className="block text-sm font-semibold text-[#0F172A] mb-1.5"
            >
              12-Digit UPI UTR Number
            </label>
            <input
              id="utr-input"
              type="text"
              inputMode="text"
              maxLength={22}
              value={utr}
              onChange={(e) => {
                setErrorMsg('');
                setUtr(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 22).toUpperCase());
              }}
              placeholder="e.g. 432918273645 or AXI2345678901"
              required
              className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white focus:border-[#4F46E5] focus:ring-2 focus:ring-indigo-100 outline-none font-mono text-base tracking-widest text-[#0F172A] transition"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              {utr.length}/22 chars entered • 10-22 alphanumeric • Each UTR can only be used once.
            </p>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-[#0F172A]">What happens next?</p>
            <p>
              • Your batch appears immediately in <strong>My Classroom</strong> with a{' '}
              <em>&ldquo;Verifying UTR — Usually takes 15 mins&rdquo;</em> badge.
            </p>
            <p>
              • Once verified by our team, live classes and PDF study notes unlock automatically.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting || utr.length < 10 || utr.length > 22}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Submitting UTR…
              </>
            ) : (
              <>
                Confirm Payment &amp; Request Access
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
