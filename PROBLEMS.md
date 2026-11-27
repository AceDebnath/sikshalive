# 🚨 Known Problems & Edge Cases to Watch

This file documents real-world problems you will face running daily live batches at scale. Keep it updated as you encounter new issues.

---

## 📅 Lecture Session Management

### 1. YouTube Stream ID Changes Daily
- **Problem**: YouTube generates new stream key/ID for each scheduled live event
- **Impact**: Admin must manually paste new 11-char ID every day
- **Mitigation**: 
  - Use "Recurring stream" in YouTube Studio (same stream key for series)
  - Or: Pre-create sessions with placeholder, update `youtube_live_id` 30 min before class
  - Future: Integrate YouTube Live Streaming API to auto-fetch stream ID

### 2. Stream Starts Late / Ends Early
- **Problem**: Teacher joins 10 min late, class runs 20 min overtime
- **Impact**: `scheduled_at` ≠ actual live time; recordings mismatch
- **Mitigation**:
  - Add `actual_started_at`, `actual_ended_at` columns to `lecture_sessions`
  - Auto-detect via YouTube API webhook (when stream goes live/ends)
  - Show "Started 12 min late" badge on session card

### 3. Recording Not Available Immediately
- **Problem**: YouTube takes 30-120 min to process recording after stream ends
- **Impact**: Students see "Recording coming soon" for hours
- **Mitigation**:
  - Add `recording_status` enum: `processing` | `ready` | `failed`
  - Poll YouTube API every 15 min via Edge Function until ready
  - Notify students via email/push when recording ready

### 4. Multiple Streams Same Day (Doubt Session + Main Class)
- **Problem**: Some batches have 2-3 live sessions per day
- **Impact**: Single `lecture_sessions` row per day insufficient
- **Mitigation**: Already handled — `session_number` increments per session, not per day

### 5. Timezone Confusion (IST vs UTC)
- **Problem**: `scheduled_at` stored as UTC, displayed as IST
- **Impact**: Students see wrong time if browser timezone differs
- **Mitigation**: 
  - Always store UTC, display with `Asia/Kolkata` timezone
  - Use `toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })`

---

## 👥 Student Experience

### 6. Student Joins Mid-Course (Missed Past Sessions)
- **Problem**: New enrollment on Day 15 — student needs Sessions 1-14 recordings
- **Impact**: Must manually grant access to past recordings
- **Mitigation**: RLS already allows — `has_approved_enrollment` gives access to ALL sessions for that batch

### 7. Student Watches at 2x Speed / Skips
- **Problem**: No tracking of actual watch time
- **Impact**: Can't verify "attended 80% of classes" for certificate
- **Mitigation**:
  - Add `lecture_views` table: `user_id, session_id, watch_duration_seconds, completed_at`
  - YouTube Player API → send heartbeat every 30 sec
  - Certificate criteria: `SUM(watch_duration) / SUM(duration) >= 0.8`

### 8. Mobile App vs Web Differences
- **Problem**: YouTube embed behaves differently on mobile (fullscreen, controls)
- **Impact**: Watermark may not show, keyboard shortcuts work
- **Mitigation**: Test on real devices; consider native app later

---

## 🎓 Certificates

### 9. Certificate Fraud (Screenshot/Edit PDF)
- **Problem**: Student edits PDF, changes name/date, shares on LinkedIn
- **Impact**: Employers can't trust certificate
- **Mitigation**:
  - Public verification page: `/verify/CERT-XXXX` shows real data from DB
  - QR code on certificate links to verification page
  - Store hash of certificate data on-chain (optional)

### 10. Certificate Criteria Too Rigid
- **Problem**: "80% attendance" fails student who had medical emergency
- **Impact**: Support tickets, bad reviews
- **Mitigation**:
  - Admin override: "Issue certificate manually" button
  - Store `criteria_json` with actual metrics for transparency

### 11. Batch Expires Before Certificate Issued
- **Problem**: Course ends, student completes last quiz 2 days later
- **Impact**: RLS blocks access to classroom, can't trigger certificate
- **Mitigation**:
  - Certificate issuance via Edge Function (bypasses RLS with service role)
  - Or: Keep batch `is_published=true` for 30 days after `ends_at` for certificate access only

---

## 💰 Payments & Enrollment

### 12. UTR Submitted Before Batch Starts
- **Problem**: Student pays 2 weeks early, batch starts later
- **Impact**: Enrollment `approved` but no sessions visible yet
- **Mitigation**: Show "Batch starts in X days" countdown on dashboard

### 13. Refund Requests After 3-4 Classes
- **Problem**: Student attends 3 classes, asks for refund
- **Impact**: Manual decision, no policy
- **Mitigation**: Define refund policy in terms (e.g., "No refund after Session 2")

### 14. Duplicate UTR from Same Student
- **Problem**: Student pays twice by mistake (refresh page)
- **Impact**: Unique constraint on `utr_number` blocks second enrollment
- **Mitigation**: Catch `23505` error, show "UTR already used — check dashboard"

---

## 🔒 Security & Piracy

### 15. Screen Recording Despite Watermark
- **Problem**: OBS/phones record entire screen including watermark
- **Impact**: Course leaked on Telegram/DDrive
- **Mitigation**:
  - Forensic watermarking (invisible, per-user) — requires Mux/Cloudflare Stream
  - Legal: DMCA takedown template ready
  - Watermark includes `session_id` + `user_id` to trace leak source

### 16. Account Sharing (Multiple People One Login)
- **Problem**: 5 friends share one account, single-device lock kicks them out
- **Impact**: Support tickets "I keep getting logged out"
- **Mitigation**: Clear messaging: "One device at a time. Logout other device first."

### 17. YouTube Embed Bypass (View Source → Get Video ID)
- **Problem**: Tech-savvy student extracts `youtube_live_id` from network tab
- **Impact**: Watches on YouTube directly (no watermark, can download)
- **Mitigation**: 
  - Short-lived signed URLs (Mux/IVS) — expires in 10 min
  - Domain restriction on YouTube (not possible with nocookie embed)

---

## 📊 Analytics & Operations

### 18. No Dashboard for "How Many Students Watched Today?"
- **Problem**: Admin guesses engagement
- **Impact**: Can't identify at-risk students
- **Mitigation**: 
  - Daily cron: aggregate `lecture_views` → `daily_session_stats` materialized view
  - Admin page: "Live now: 1,243 viewers | Peak: 1,456 | Avg watch: 142 min"

### 19. Teacher No-Show
- **Problem**: Teacher sick, no class, students waiting
- **Impact**: Angry students, refund requests
- **Mitigation**:
  - "Teacher hasn't started stream" alert after 10 min past `scheduled_at`
  - Auto-post announcement: "Class delayed by 15 min"

### 20. Batch Capacity Limits
- **Problem**: 5,000 students in one batch → chat spam, support overload
- **Impact**: Quality drops
- **Mitigation**: 
  - Add `max_students` to `batches`, enforce at enrollment
  - Split into "Batch A", "Batch B" with same content

---

## 🛠 Technical Debt

### 21. Supabase Free Tier Limits
| Limit | Current | At 5,000 Students |
|-------|---------|-------------------|
| DB size | 500 MB | ~200 MB (ok) |
| Realtime connections | 200 | **Bottleneck** |
| Edge Function invocations | 500k/mo | ~100k/mo (ok) |
| Bandwidth | 2 GB | **May exceed** |
| Auth MAU | 50,000 | 5,000 (ok) |

**Fix**: Implement connection pooling (PgBouncer), move heavy queries to Edge Functions

### 22. No Automated Testing
- **Problem**: Manual testing only
- **Impact**: Regressions in RLS, payment flow
- **Mitigation**: Add Vitest + Playwright CI

### 23. Error Tracking Only Console.log
- **Problem**: Production errors invisible
- **Mitigation**: Add Sentry (free 5k errors/mo)

---

## 📱 Mobile / PWA

### 24. Background Playback Stops
- **Problem**: Student locks phone, YouTube pauses
- **Impact**: Can't listen while commuting
- **Mitigation**: Native app with background audio; or PWA with media session API

### 25. Offline Download Requests
- **Problem**: Students want to download for offline
- **Impact**: Piracy risk
- **Mitigation**: DRM-protected offline (Mux/IVS) only; not on YouTube

---

## 📝 To Add As You Encounter Them

```
[DATE] Problem: [Description]
Impact: [User/Business impact]
Mitigation: [What you did or plan to do]
Status: [Open / Fixed / WontFix]
```

---

*Last updated: 2026-11-27 — Initial version*