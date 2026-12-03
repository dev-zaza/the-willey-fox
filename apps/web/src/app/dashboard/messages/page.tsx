'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, Ban, ExternalLink, Flag, MapPin, MoreVertical, QrCode as QrCodeIcon, Send, User, X } from 'lucide-react';
import {
  messages as messagesApi,
  qrCodes,
  reports,
  users as usersApi,
  type Conversation,
  type Message,
  type Report,
  type ReportResponse,
} from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'found' | 'family' | 'community';

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatTimeHm(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Same Mapbox style as the main dashboard map (map-inner.tsx). */
const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? '';

function buildMapboxStaticUrl(lat: number, lng: number): string {
  const pin = `pin-s+d9381e(${lng.toFixed(5)},${lat.toFixed(5)})`;
  const view = `${lng.toFixed(5)},${lat.toFixed(5)},15,0`;
  return `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/${pin}/${view}/600x300@2x?access_token=${MAPBOX_TOKEN}`;
}

function MessagesInboxContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialReportId = searchParams.get('reportId');

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [lostReports, setLostReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [activeConvo, setActiveConvo] = useState<Conversation | null>(null);
  const [activeReport, setActiveReport] = useState<Report | null>(null);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [msgsLoading, setMsgsLoading] = useState(false);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [showConvoMenu, setShowConvoMenu] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const [reportReply, setReportReply] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const [reportResponses, setReportResponses] = useState<ReportResponse[]>([]);
  const [sightingMode, setSightingMode] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reportInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([messagesApi.listConversations(), reports.list().catch(() => [] as Report[])])
      .then(async ([convos, items]) => {
        if (cancelled) return;
        setConversations(convos);
        setLostReports(items);

        if (initialReportId) {
          const found = items.find((r) => r.id === initialReportId);
          if (found) {
            setActiveConvo(null);
            setActiveReport(found);
            setReportResponses(found.responses ?? []);
          } else {
            try {
              const fetched = await reports.get(initialReportId);
              if (!cancelled && fetched) {
                let withTag: Report = fetched;
                try {
                  const tag = await qrCodes.get(fetched.qrCodeId);
                  withTag = {
                    ...fetched,
                    qrCode: {
                      name: tag.name,
                      label: tag.label,
                      category: tag.category,
                      uniqueCode: tag.uniqueCode,
                      photoUrl: tag.photoUrl ?? null,
                    },
                  };
                } catch {
                  // Tag details are optional; the alert still renders without them
                }
                setLostReports((prev) => (prev.some((r) => r.id === withTag.id) ? prev : [withTag, ...prev]));
                setActiveConvo(null);
                setActiveReport(withTag);
                setReportResponses(withTag.responses ?? []);
              }
            } catch {
              // Report not accessible or not found
            }
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialReportId]);

  const filteredConvos = useMemo(() => {
    if (filter === 'found' || filter === 'community') return [];
    return conversations;
  }, [conversations, filter]);

  const filteredReports = useMemo(() => {
    if (filter === 'family') return [];
    if (filter === 'community') return lostReports.filter((r) => r.isPublicBroadcast);
    if (filter === 'found') return lostReports;
    return lostReports;
  }, [lostReports, filter]);

  async function openConversation(convo: Conversation) {
    setActiveReport(null);
    setActiveConvo(convo);
    setMsgsLoading(true);
    try {
      const data = await messagesApi.listMessages(convo.id);
      setMsgs([...data].reverse());
      await messagesApi.markRead(convo.id);
      setConversations((prev) => prev.map((c) => (c.id === convo.id ? { ...c, unreadCount: 0 } : c)));
    } finally {
      setMsgsLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }

  function selectReport(r: Report) {
    setActiveConvo(null);
    setActiveReport(r);
    setReportResponses(r.responses ?? []);
    setSightingMode(false);
    setReportReply('');
  }

  async function sendReportReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeReport || !reportReply.trim()) return;
    setReportSending(true);
    const body = sightingMode ? `Sighting: ${reportReply.trim()}` : reportReply.trim();
    try {
      const created = await reports.respond(activeReport.id, body);
      setReportResponses((prev) => [...prev, created]);
      setReportReply('');
      setSightingMode(false);
    } catch {
      const fallback: ReportResponse = {
        id: `local-${Date.now()}`,
        message: body,
        guardianName: user ? `${user.firstName} ${user.lastName}`.trim() : 'You',
        createdAt: new Date().toISOString(),
      };
      setReportResponses((prev) => [...prev, fallback]);
      setReportReply('');
      setSightingMode(false);
    } finally {
      setReportSending(false);
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!reply.trim() || !activeConvo) return;
    setSending(true);
    try {
      const msg = await messagesApi.send(activeConvo.id, reply.trim());
      setMsgs((prev) => [...prev, msg]);
      setReply('');
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    } finally {
      setSending(false);
    }
  }

  async function handleBlockUser() {
    if (!activeConvo?.otherParticipant) return;
    const other = activeConvo.otherParticipant;
    if (!confirm(`Block ${other.firstName} ${other.lastName}? They won't be able to send you messages.`)) return;
    setActionLoading(true);
    setShowConvoMenu(false);
    try {
      await usersApi.blockUser(other.id);
      setActiveConvo(null);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to block user');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReportUser() {
    if (!activeConvo?.otherParticipant || !reportReason.trim()) return;
    setActionLoading(true);
    try {
      await usersApi.reportUser(activeConvo.otherParticipant.id, reportReason.trim(), 'message', activeConvo.id);
      setShowReportModal(false);
      setReportReason('');
      alert('Report submitted. Our team will review it.');
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to submit report');
    } finally {
      setActionLoading(false);
    }
  }

  const other = activeConvo?.otherParticipant;
  const showThread = Boolean(activeConvo || activeReport);

  const activeReportIsMissing = activeReport
    ? Boolean(activeReport.isPublicBroadcast || /missing/i.test(activeReport.finderNotes ?? ''))
    : false;
  const activeReportPhotoCandidate = activeReport?.photoUrl || activeReport?.qrCode?.photoUrl || null;
  const activeReportPhoto = activeReportPhotoCandidate && failedPhotoUrl !== activeReportPhotoCandidate
    ? activeReportPhotoCandidate
    : null;
  const activeReportName =
    activeReport?.qrCode?.name || activeReport?.qrCode?.label || activeReport?.qrCode?.category || 'Item';
  const activeReportLat = activeReport?.locationLat ? Number(activeReport.locationLat) : null;
  const activeReportLng = activeReport?.locationLng ? Number(activeReport.locationLng) : null;
  const hasValidCoords =
    activeReportLat !== null &&
    activeReportLng !== null &&
    Number.isFinite(activeReportLat) &&
    Number.isFinite(activeReportLng);

  return (
    <div className="min-h-screen bg-[#F1E7D8] lg:h-screen lg:overflow-hidden">
      <div className="flex min-h-screen flex-col lg:h-full lg:flex-row">
        <aside className={cn('border-[#E3D8C6] bg-white lg:w-[380px] lg:flex-shrink-0 lg:border-r', showThread && 'hidden lg:block')}>
          <div className="border-b border-[#E3D8C6] px-5 py-5">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#17130F]">Inbox</h1>
            <p className="mt-1 text-xs text-[#8A7B67]">Messages with finders · Alerts are under the bell</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['found', 'Found items'],
                  ['family', 'Family'],
                  ['community', 'Community'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-xs font-bold',
                    filter === id ? 'bg-[#17130F] text-white' : 'bg-[#F1E7D8] text-[#5C5245]',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-y-auto lg:h-[calc(100vh-7.5rem)]">
            {loading ? <p className="px-5 py-10 text-sm text-[#8A7B67]">Loading…</p> : null}

            {!loading && filteredReports.map((r) => {
              const isMissing = r.isPublicBroadcast || /missing/i.test(r.finderNotes ?? '');
              const title = isMissing
                ? `Missing: ${r.qrCode?.name || r.qrCode?.label || 'person'}`
                : `Found: ${r.qrCode?.name || r.qrCode?.label || r.qrCode?.category || 'tag'}`;
              const when = new Date(r.createdAt);
              const whenLabel = Number.isNaN(when.getTime())
                ? ''
                : when.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
              const thumb = r.photoUrl || r.qrCode?.photoUrl || null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => selectReport(r)}
                  className={cn(
                    'flex w-full gap-3 border-b border-[#E3D8C6] px-5 py-4 text-left hover:bg-[#FBF7F1]',
                    activeReport?.id === r.id && 'bg-[#FFF3EE]',
                    isMissing && activeReport?.id !== r.id && 'bg-[#F5F3FF]/60',
                  )}
                >
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumb}
                      alt={title}
                      className="h-9 w-9 flex-shrink-0 rounded-full object-cover ring-2 ring-[#E3D8C6]"
                    />
                  ) : (
                    <span
                      className={cn(
                        'flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold text-white',
                        isMissing ? 'bg-[#D9381E]' : 'bg-emerald-600',
                      )}
                    >
                      {isMissing ? '!' : '✓'}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="whitespace-normal break-words text-sm font-bold text-[#17130F]">
                        {title}
                      </span>
                      <span className="flex-shrink-0 text-[11px] text-[#8A7B67]" title={when.toLocaleString()}>
                        {whenLabel}
                      </span>
                    </span>
                    <span className="mt-0.5 block whitespace-normal break-words text-xs text-[#5C5245]">
                      {r.finderNotes || r.locationAddress || r.finderContact || 'Open for details'}
                    </span>
                    <span className="mt-1 flex gap-1">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          isMissing ? 'bg-[#FFE8E2] text-[#D9381E]' : 'bg-emerald-50 text-emerald-700',
                        )}
                      >
                        {isMissing ? 'Missing' : 'Found'}
                        {r.qrCode?.category ? ` · ${r.qrCode.category}` : ''}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}

            {!loading && filteredConvos.map((convo) => {
              const who = convo.otherParticipant;
              const initials = who ? `${who.firstName[0]}${who.lastName[0]}` : '?';
              return (
                <button
                  key={convo.id}
                  type="button"
                  onClick={() => void openConversation(convo)}
                  className={cn(
                    'flex w-full gap-3 border-b border-[#E3D8C6] px-5 py-4 text-left hover:bg-[#FBF7F1]',
                    activeConvo?.id === convo.id && 'bg-[#FFF3EE]',
                  )}
                >
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-xs font-bold text-white">
                    {initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-[#17130F]">
                        {who ? `${who.firstName} ${who.lastName}` : 'Conversation'}
                      </span>
                      <span className="text-[11px] text-[#8A7B67]">
                        {convo.lastMessage
                          ? new Date(convo.lastMessage.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : ''}
                      </span>
                    </span>
                    {convo.lastMessage ? (
                      <span className="mt-0.5 block truncate text-xs text-[#5C5245]">{convo.lastMessage.body}</span>
                    ) : null}
                    {convo.unreadCount > 0 ? (
                      <span className="mt-1 inline-block rounded-full bg-[#E7DCCA] px-2 py-0.5 text-[10px] font-bold text-[#5C5245]">
                        {convo.unreadCount} unread
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}

            {!loading && filteredConvos.length === 0 && filteredReports.length === 0 ? (
              <p className="px-5 py-16 text-center text-sm text-[#8A7B67]">
                Conversations with finders will appear here.
              </p>
            ) : null}
          </div>
        </aside>

        <section className={cn('flex min-h-0 flex-1 flex-col bg-[#F6EFE4]', !showThread && 'hidden lg:flex')}>
          {!showThread ? (
            <div className="flex flex-1 items-center justify-center text-sm text-[#8A7B67]">Select a thread</div>
          ) : activeReport ? (
            <>
              {/* Top Alert Header */}
              <div className="flex items-center gap-3 border-b border-[#E3D8C6] bg-white px-5 py-3.5">
                <button type="button" className="lg:hidden" onClick={() => setActiveReport(null)} aria-label="Back">
                  ←
                </button>
                <div
                  className={cn(
                    'flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-white',
                    activeReportIsMissing ? 'bg-[#D9381E]' : 'bg-emerald-600',
                  )}
                >
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#17130F]">
                    {activeReportIsMissing
                      ? `${activeReport.qrCode?.category ? `${activeReport.qrCode.category} Alert` : 'Missing Alert'} · community notice`
                      : 'Finder report'}
                  </p>
                  <p className="truncate text-xs text-[#8A7B67]">
                    Reported {formatRelativeTime(activeReport.createdAt)}
                    {activeReport.isPublicBroadcast
                      ? ' · sent to emergency contacts, family group and members nearby'
                      : ' · sent to emergency contacts'}
                  </p>
                </div>
                <span className="hidden rounded-full border border-[#E3D8C6] bg-[#FBF7F1] px-3 py-1 text-xs font-semibold text-[#17130F] sm:inline-flex">
                  {activeReport.status === 'resolved' ? 'Resolved ✓' : 'Active alert'}
                </span>
              </div>

              {/* Scrollable Alert Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <p className="text-center text-[11px] font-medium text-[#8A7B67]">
                  {formatTimeHm(activeReport.createdAt) ? `Today · ${formatTimeHm(activeReport.createdAt)}` : ''}
                </p>

                {/* Prototype-style Alert Card */}
                <div
                  className={cn(
                    'max-w-2xl rounded-2xl border p-5 shadow-sm',
                    activeReportIsMissing
                      ? 'border-[#F2C7BA] bg-[#FFF8F5]'
                      : 'border-[#E3D8C6] bg-white',
                  )}
                >
                  <h2 className="text-base font-extrabold text-[#17130F]">
                    {activeReportName}
                    {activeReport.locationAddress
                      ? ` · last seen ${formatTimeHm(activeReport.createdAt)} near ${activeReport.locationAddress}`
                      : ` · reported ${formatTimeHm(activeReport.createdAt)}`}
                  </h2>
                  {activeReport.finderNotes ? (
                    <p className="mt-1 text-xs text-[#5C5245]">{activeReport.finderNotes}</p>
                  ) : null}

                  <div className="mt-4 flex flex-col gap-4 sm:flex-row">
                    {/* Missing item / person photo */}
                    <div className="h-32 w-32 flex-shrink-0 overflow-hidden rounded-xl border border-[#E3D8C6] bg-[#C5B9A5]">
                      {activeReportPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={activeReportPhoto}
                          alt={activeReportName}
                          className="h-full w-full object-cover"
                          onError={() => setFailedPhotoUrl(activeReportPhoto)}
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center px-2 text-center text-[#8A7B67]">
                          <User className="h-12 w-12 opacity-60" />
                          <span className="mt-1 text-[10px] leading-tight">No photo on this tag</span>
                        </div>
                      )}
                    </div>

                    {/* Details column */}
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8A7B67]">Last seen</p>
                        <p className="text-xs font-semibold text-[#17130F]">
                          {activeReport.locationAddress || 'Location shared by reporter'}
                          {formatTimeHm(activeReport.createdAt) ? ` · ${formatTimeHm(activeReport.createdAt)}` : ''}
                        </p>
                      </div>

                      {activeReport.finderContact ? (
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#8A7B67]">Contact</p>
                          <p className="text-xs text-[#17130F]">{activeReport.finderContact}</p>
                        </div>
                      ) : null}

                      {activeReport.qrCode?.uniqueCode ? (
                        <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-[#DFD2BE] bg-white/90 px-3 py-2">
                          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[#17130F] text-white">
                            <QrCodeIcon className="h-4 w-4" />
                          </div>
                          <p className="text-[11px] leading-snug text-[#5C5245]">
                            <span className="font-bold text-[#17130F]">Tag {activeReport.qrCode.uniqueCode}</span> — if
                            you find it, scan it to open the emergency profile.
                          </p>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] text-[#8A7B67]">Sent to:</span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          Emergency contacts
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          Family group
                        </span>
                        {activeReport.isPublicBroadcast ? (
                          <span className="rounded-full bg-[#FFE8E2] px-2.5 py-0.5 text-[10px] font-bold text-[#D9381E]">
                            Members within 2 km
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSightingMode(true);
                        reportInputRef.current?.focus();
                      }}
                      className="rounded-lg bg-[#D9381E] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#c02f18]"
                    >
                      I&apos;ve seen this
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSightingMode(false);
                        reportInputRef.current?.focus();
                      }}
                      className="rounded-lg bg-[#17130F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2c251e]"
                    >
                      Message the guardian
                    </button>
                    <a
                      href="tel:999"
                      className="inline-flex items-center rounded-lg border border-[#E3D8C6] bg-white px-3.5 py-2 text-xs font-bold text-[#17130F] hover:bg-[#FBF7F1]"
                    >
                      Call 999
                    </a>
                  </div>
                </div>

                {/* Embedded Last-Seen Map Preview */}
                {hasValidCoords && activeReportLat !== null && activeReportLng !== null ? (
                  <div className="max-w-3xl overflow-hidden rounded-2xl border border-[#E3D8C6] bg-white shadow-sm">
                    <div className="relative h-48 w-full bg-[#EAE2D6]">
                      {MAPBOX_TOKEN ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={buildMapboxStaticUrl(activeReportLat, activeReportLng)}
                          alt="Last seen location map"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-[#8A7B67]">
                          Mapbox token missing. Set NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN in apps/web/.env.local
                        </div>
                      )}
                      <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#17130F]/90 px-3 py-1 text-[11px] font-bold text-white text-white-force">
                        <MapPin className="h-3 w-3" />
                        Last seen · {activeReport.locationAddress || `${activeReportLat.toFixed(4)}, ${activeReportLng.toFixed(4)}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <p className="text-xs text-[#8A7B67]">
                        Pin placed at {formatTimeHm(activeReport.createdAt)} · auto-retracts when the alert is resolved
                      </p>
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${activeReportLat},${activeReportLng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg border border-[#E3D8C6] bg-white px-3 py-1.5 text-xs font-bold text-[#17130F] hover:bg-[#FBF7F1]"
                      >
                        Directions
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ) : null}

                {/* Sightings & Replies Thread */}
                {reportResponses.length > 0 ? (
                  <div className="max-w-3xl space-y-2.5">
                    {reportResponses.map((resp) => (
                      <div key={resp.id} className="space-y-1">
                        <div className="rounded-2xl border border-[#E3D8C6] bg-white px-4 py-3 text-sm text-[#17130F] shadow-sm">
                          {resp.message}
                        </div>
                        <p className="px-1 text-[11px] text-[#8A7B67]">
                          {resp.guardianName || 'Guardian'} · {formatTimeHm(resp.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Bottom Composer */}
              <form
                onSubmit={sendReportReply}
                className="flex items-center gap-2 border-t border-[#E3D8C6] bg-white px-4 py-3"
              >
                <input
                  ref={reportInputRef}
                  type="text"
                  value={reportReply}
                  onChange={(e) => setReportReply(e.target.value)}
                  placeholder={
                    sightingMode
                      ? 'Share where and when you saw them…'
                      : 'Message the guardian…'
                  }
                  className="flex-1 rounded-xl border border-[#E3D8C6] bg-[#FBF7F1] px-4 py-2.5 text-sm text-[#17130F] outline-none focus:border-[#D9381E]"
                />
                <button
                  type="submit"
                  disabled={reportSending || !reportReply.trim()}
                  className="rounded-xl bg-[#17130F] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                >
                  {reportSending ? 'Sending…' : 'Send'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 border-b border-[#E3D8C6] bg-white px-4 py-3">
                <button type="button" className="lg:hidden" onClick={() => setActiveConvo(null)} aria-label="Back">
                  ←
                </button>
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1D4ED8] text-xs font-bold text-white">
                  {other ? `${other.firstName?.[0] ?? ''}${other.lastName?.[0] ?? ''}` || '?' : '?'}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#17130F]">
                    {other ? `${other.firstName} ${other.lastName}` : 'Conversation'}
                  </p>
                  <p className="text-xs text-[#8A7B67]">Anonymous relay — your details are never shown</p>
                </div>
                {other ? (
                  <div className="relative" ref={menuRef}>
                    <button type="button" onClick={() => setShowConvoMenu((v) => !v)} className="p-1 text-[#8A7B67]">
                      <MoreVertical className="h-5 w-5" />
                    </button>
                    {showConvoMenu ? (
                      <div className="absolute right-0 top-8 z-20 w-44 overflow-hidden rounded-xl border border-[#E3D8C6] bg-white shadow-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setShowConvoMenu(false);
                            setShowReportModal(true);
                          }}
                          className="flex w-full items-center gap-2 px-4 py-2.5 text-sm"
                        >
                          <Flag className="h-4 w-4 text-amber-500" />
                          Report user
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBlockUser()}
                          disabled={actionLoading}
                          className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-red-600"
                        >
                          <Ban className="h-4 w-4" />
                          Block user
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {showReportModal ? (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                  <div className="w-full max-w-md rounded-2xl border border-[#E3D8C6] bg-white p-6">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-semibold">Report User</h3>
                      <button type="button" onClick={() => setShowReportModal(false)}>
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                    <textarea
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder="Describe the issue"
                      rows={4}
                      className="mb-4 w-full rounded-xl border border-[#E3D8C6] px-3 py-2.5 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowReportModal(false)}
                        className="flex-1 rounded-xl border py-2 text-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReportUser()}
                        disabled={actionLoading || reportReason.trim().length < 3}
                        className="flex-1 rounded-xl bg-amber-500 py-2 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        Submit
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                {msgsLoading ? (
                  <p className="py-10 text-center text-sm text-[#8A7B67]">Loading…</p>
                ) : (
                  msgs.map((msg) => {
                    const isMe = msg.senderId === user?.id;
                    return (
                      <div key={msg.id} className={cn('flex', isMe ? 'justify-end' : 'justify-start')}>
                        <div
                          className={cn(
                            'max-w-xs rounded-2xl px-4 py-2.5 text-sm',
                            isMe ? 'rounded-tr-sm bg-brand-500 text-white' : 'rounded-tl-sm border border-[#E3D8C6] bg-white',
                          )}
                        >
                          {msg.body}
                          <p className={cn('mt-1 text-[11px]', isMe ? 'text-white/80' : 'text-[#8A7B67]')}>
                            {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={sendMessage} className="flex items-end gap-2 border-t border-[#E3D8C6] bg-white px-4 py-3">
                <textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage(e);
                    }
                  }}
                  placeholder="Write a reply…"
                  rows={1}
                  className="flex-1 resize-none rounded-2xl border border-[#E3D8C6] bg-[#FBF7F1] px-4 py-2.5 text-sm outline-none focus:border-brand-500"
                />
                <button
                  type="submit"
                  disabled={sending || !reply.trim()}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#17130F] text-white disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F1E7D8] text-sm text-[#8A7B67]">
          Loading Inbox…
        </div>
      }
    >
      <MessagesInboxContent />
    </Suspense>
  );
}
