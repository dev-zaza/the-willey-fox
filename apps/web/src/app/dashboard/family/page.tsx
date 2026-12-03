'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Pencil,
  PawPrint,
  Plus,
  Tag,
  Trash2,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  families,
  qrCodes,
  reports,
  type FamilyDetail,
  type FamilyMembership,
} from '@/lib/api';
import { isProTier } from '@safetag/shared';
import {
  AddFamilyProfileSheet,
  QuickAddChips,
} from '@/components/family/add-family-profile-sheet';
import {
  createAndLinkFamilyProfiles,
  FAMILY_PROFILE_LABELS,
  FamilyProfileLimitError,
  type FamilyProfileCategory,
} from '@/lib/family-profiles';
import { readCurrentPosition } from '@/lib/geo';

export default function FamilyPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<FamilyMembership[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FamilyDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState<{ text: string; acceptUrl?: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetRelationship, setSheetRelationship] = useState('');
  const [sheetCategory, setSheetCategory] = useState<FamilyProfileCategory>('person');
  const [addingProfile, setAddingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    const data = await families.list();
    setItems(data);
    return data;
  }, []);

  useEffect(() => {
    loadList()
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [loadList]);

  function backToList() {
    setSelectedId(null);
    setDetail(null);
    setSheetOpen(false);
    setInviteError('');
    setProfileError('');
    setRenamingId(null);
  }

  async function createFamily() {
    if (!name.trim()) return;
    setCreating(true);
    try {
      const created = await families.create(name.trim());
      setName('');
      await loadList();
      await openFamily(created.id);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to create family');
    } finally {
      setCreating(false);
    }
  }

  async function openFamily(id: string) {
    setSelectedId(id);
    setDetailLoading(true);
    setInviteError('');
    setProfileError('');
    setRenamingId(null);
    try {
      const data = await families.get(id);
      setDetail(data);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to load family');
      setSelectedId(null);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function saveRename(familyId: string) {
    if (!renameValue.trim()) return;
    setSavingRename(true);
    try {
      const updated = await families.rename(familyId, renameValue.trim());
      setItems((prev) =>
        prev.map((f) => (f.familyId === familyId ? { ...f, familyName: updated.name } : f)),
      );
      if (detail?.id === familyId) {
        setDetail({ ...detail, name: updated.name });
      }
      setRenamingId(null);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to rename family');
    } finally {
      setSavingRename(false);
    }
  }

  async function deleteFamily(familyId: string, familyName: string) {
    if (
      !confirm(
        `Delete “${familyName}”? Members lose access. QR profiles stay on the owner’s account but leave this group.`,
      )
    ) {
      return;
    }
    setDeletingId(familyId);
    try {
      await families.delete(familyId);
      const next = await loadList();
      if (selectedId === familyId) {
        backToList();
      }
      if (next.length === 0) {
        router.push('/dashboard/people');
      }
    } catch (e: unknown) {
      const msg =
        e instanceof Error
          ? e.message
          : 'Failed to delete family. Only the owner can delete a group.';
      alert(msg);
    } finally {
      setDeletingId(null);
    }
  }

  async function addMember() {
    if (!selectedId || !memberEmail.trim()) return;
    setInviting(true);
    setInviteError('');
    setInviteSuccess(null);
    try {
      const result = await families.addMember(selectedId, { email: memberEmail.trim() });
      setMemberEmail('');
      await openFamily(selectedId);
      if (result.invited) {
        setInviteSuccess({
          text: `Invite sent to ${result.email ?? 'member'}. You can also share the join link directly below.`,
          acceptUrl: result.acceptUrl,
        });
      } else if (result.added) {
        setInviteSuccess({
          text: 'Member added as a family guardian and notified by email.',
        });
      }
    } catch (e: unknown) {
      setInviteError(e instanceof Error ? e.message : 'Failed to invite member');
    } finally {
      setInviting(false);
    }
  }

  async function copyLink(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      window.prompt('Copy invite link:', url);
    }
  }

  async function cancelInvite(inviteId: string) {
    if (!selectedId) return;
    try {
      await families.cancelInvite(selectedId, inviteId);
      await openFamily(selectedId);
    } catch (e: unknown) {
      setInviteError(e instanceof Error ? e.message : 'Failed to cancel invite');
    }
  }

  async function addProfile(draft: { name: string; relationship: string; category: FamilyProfileCategory }) {
    if (!selectedId) return;
    setAddingProfile(true);
    setProfileError('');
    try {
      await createAndLinkFamilyProfiles(selectedId, [draft]);
      await openFamily(selectedId);
    } catch (e: unknown) {
      if (e instanceof FamilyProfileLimitError) {
        setProfileError(e.message);
        if (e.created.length > 0) await openFamily(selectedId);
        throw e;
      }
      const message = e instanceof Error ? e.message : 'Failed to add profile';
      setProfileError(message);
      throw e instanceof Error ? e : new Error(message);
    } finally {
      setAddingProfile(false);
    }
  }

  function openSheet(relationship = '', category: FamilyProfileCategory = 'person') {
    setSheetRelationship(relationship);
    setSheetCategory(category);
    setSheetOpen(true);
  }

  const isOwner = Boolean(user && detail && detail.ownerId === user.id);
  const isPro = isProTier(user?.subscriptionTier);
  const ownedFamilyCount = items.filter(
    (f) => f.role?.toLowerCase() === 'owner' || (!!user?.id && f.ownerId === user.id),
  ).length;
  const atFamilyLimit = !isPro && ownedFamilyCount >= 1;

  if (selectedId) {
    return (
      <div className="min-h-screen bg-surface pb-8">
        <div className="border-b border-surface-border bg-surface-card px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={backToList}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#7a6957] hover:text-brand-500"
            >
              <ArrowLeft className="h-4 w-4" />
              All families
            </button>
            <Link
              href="/dashboard/people"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-[#7a6957] hover:bg-black/5 hover:text-[#17130F]"
            >
              <X className="h-4 w-4" />
              Exit
            </Link>
          </div>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {renamingId === selectedId ? (
                <div className="flex flex-wrap gap-2">
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void saveRename(selectedId)}
                    className="min-w-0 flex-1 rounded-xl border border-surface-border bg-surface-elevated px-3 py-2 text-sm font-semibold text-[var(--text-primary)]"
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={savingRename || !renameValue.trim()}
                    onClick={() => void saveRename(selectedId)}
                    className="rounded-xl bg-brand-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingId(null)}
                    className="rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold text-[#7a6957]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <h1 className="text-xl font-bold text-[var(--text-primary)]">
                  {detail?.name ?? 'Family'}
                </h1>
              )}
            </div>
            {isOwner && renamingId !== selectedId ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(selectedId);
                    setRenameValue(detail?.name ?? '');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-2.5 py-1.5 text-xs font-bold text-[#5C5245] hover:bg-black/5"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename
                </button>
                <button
                  type="button"
                  disabled={deletingId === selectedId}
                  onClick={() => void deleteFamily(selectedId, detail?.name ?? 'this family')}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deletingId === selectedId ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mx-auto max-w-2xl space-y-5 p-4">
          {detailLoading || !detail ? (
            <p className="text-sm text-[#7a6957]">Loading…</p>
          ) : (
            <>
              <section>
                <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-[#7a6957]">
                  Adults &amp; Guardians · {detail.members.length}
                </p>
                <p className="mb-3 px-1 text-xs leading-5 text-[#7a6957]">
                  Invite adult guardians by email — existing accounts are linked immediately; new emails get a join link. Kids don&apos;t need email — add them as QR profiles below.
                </p>
                <div className="overflow-hidden rounded-2xl border border-surface-border bg-surface-card">
                  {detail.members.map((m, i) => {
                    const isMe = m.userId === user?.id;
                    return (
                      <div
                        key={m.id}
                        className={`flex items-center gap-3 px-4 py-3 ${
                          i < detail.members.length - 1 ? 'border-b border-surface-border' : ''
                        }`}
                      >
                        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-sm font-bold text-brand-500">
                          {(m.firstName?.[0] ?? '') + (m.lastName?.[0] ?? '') || <User className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {m.firstName} {m.lastName}
                            {isMe ? ' (you)' : ''}
                          </p>
                          <p className="truncate text-xs text-[#7a6957]">{m.email}</p>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            m.role === 'owner' ? 'bg-green-50 text-green-700' : 'bg-black/5 text-[#7a6957]'
                          }`}
                        >
                          {m.role}
                        </span>
                        {isOwner && m.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() =>
                              families.removeMember(selectedId, m.userId).then(() => openFamily(selectedId))
                            }
                            className="text-xs font-medium text-red-500"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isOwner && (
                  <div className="mt-3 space-y-2 rounded-2xl border border-surface-border bg-surface-card p-4">
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && addMember()}
                        placeholder="Adult member email"
                        className="flex-1 rounded-xl border border-surface-border bg-surface-elevated px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[#9d8c7a]"
                      />
                      <button
                        type="button"
                        onClick={addMember}
                        disabled={inviting || !memberEmail.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        <UserPlus className="h-4 w-4" />
                        {inviting ? '…' : 'Invite'}
                      </button>
                    </div>
                    {inviteError && <p className="text-xs text-red-600">{inviteError}</p>}
                    {inviteSuccess && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                        <span>{inviteSuccess.text}</span>
                        {inviteSuccess.acceptUrl && (
                          <button
                            type="button"
                            onClick={() => void copyLink('latest', inviteSuccess.acceptUrl!)}
                            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-green-700 border border-green-200 hover:bg-green-100"
                          >
                            {copiedId === 'latest' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedId === 'latest' ? 'Copied' : 'Copy invite link'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(detail.pendingInvites?.length ?? 0) > 0 && (
                  <div className="mt-3 rounded-2xl border border-dashed border-[#E3D8C6] bg-[#FBF7F1] px-4 py-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#7a6957]">
                      Pending invites
                    </p>
                    <ul className="mt-2 space-y-2">
                      {detail.pendingInvites!.map((inv) => (
                        <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C5245]">
                          <span>
                            {inv.email} · expires {new Date(inv.expiresAt).toLocaleDateString('en-GB')}
                          </span>
                          {isOwner && (
                            <div className="flex items-center gap-2">
                              {inv.acceptUrl && (
                                <button
                                  type="button"
                                  onClick={() => void copyLink(inv.id, inv.acceptUrl!)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#E3D8C6] bg-white px-2 py-1 font-semibold text-[#5C5245] hover:bg-black/5"
                                >
                                  {copiedId === inv.id ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />}
                                  {copiedId === inv.id ? 'Copied' : 'Copy link'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void cancelInvite(inv.id)}
                                className="font-semibold text-red-600 hover:underline"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section>
                <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-[#7a6957]">
                  QR profiles · {detail.qrCodes.length}
                </p>
                <p className="mb-3 px-1 text-xs leading-5 text-[#7a6957]">
                  Kids, pets, and others without an account. Each one gets a QR safety tag.
                </p>

                {isOwner && (
                  <div className={`mb-3 ${addingProfile ? 'pointer-events-none opacity-50' : ''}`}>
                    <QuickAddChips onSelect={(relationship, category) => openSheet(relationship, category)} />
                  </div>
                )}

                {detail.qrCodes.length === 0 ? (
                  <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-8 text-center">
                    <Tag className="mx-auto h-7 w-7 text-[#9d8c7a]" />
                    <p className="mt-2 text-sm text-[#7a6957]">
                      No QR profiles yet. Add a child or pet by name — no email needed.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-surface-border bg-surface-card">
                    {detail.qrCodes.map((qr, i) => {
                      const Icon = qr.category === 'pet' ? PawPrint : User;
                      const relationship =
                        typeof qr.customFields?.relationship === 'string'
                          ? qr.customFields.relationship
                          : null;
                      const categoryLabel =
                        qr.category === 'person' || qr.category === 'pet'
                          ? FAMILY_PROFILE_LABELS[qr.category]
                          : qr.category;
                      return (
                        <div
                          key={qr.id}
                          className={`flex flex-col gap-2 px-4 py-3 ${
                            i < detail.qrCodes.length - 1 ? 'border-b border-surface-border' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            {qr.photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={qr.photoUrl}
                                alt=""
                                className="h-10 w-10 flex-shrink-0 rounded-xl object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-500/10">
                                <Icon className="h-4 w-4 text-brand-500" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-[var(--text-primary)]">{qr.name}</p>
                              <p className="text-xs capitalize text-[#7a6957]">
                                {relationship || categoryLabel}
                              </p>
                            </div>
                            {qr.isLost && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
                                <AlertTriangle className="h-3 w-3" />
                                Lost
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2 pl-[52px]">
                            <Link
                              href={`/dashboard/qr/${qr.id}`}
                              className="rounded-lg bg-brand-500/10 px-2.5 py-1 text-[11px] font-bold text-brand-600"
                            >
                              View QR / Edit
                            </Link>
                            <button
                              type="button"
                              className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600"
                              onClick={async () => {
                                try {
                                  if (qr.isLost) {
                                    await qrCodes.markFound(qr.id);
                                  } else {
                                    await qrCodes.markLost(qr.id);
                                    const loc = await readCurrentPosition();
                                    await reports.createMissing({
                                      qrCodeId: qr.id,
                                      description: qr.name,
                                      lat: loc?.lat,
                                      lng: loc?.lng,
                                      requestBroadcast: qr.category === 'person' || qr.category === 'medical',
                                    });
                                  }
                                  await openFamily(selectedId);
                                } catch (e: unknown) {
                                  alert(e instanceof Error ? e.message : 'Failed to update status');
                                }
                              }}
                            >
                              {qr.isLost ? 'Mark found' : 'Mark missing'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => openSheet()}
                      disabled={addingProfile}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-500 py-3.5 text-sm font-semibold text-brand-500 disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                      {addingProfile ? 'Adding…' : 'Add a child, pet, or profile'}
                    </button>
                    {profileError && <p className="mt-2 text-xs text-red-600">{profileError}</p>}
                  </>
                )}
              </section>
            </>
          )}
        </div>

        <AddFamilyProfileSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onAdd={addProfile}
          initialRelationship={sheetRelationship}
          initialCategory={sheetCategory}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F1E7D8] pb-8">
      <div className="border-b border-[#E3D8C6] bg-white px-4 py-5 lg:px-10">
        <div className="mb-3 flex items-center justify-between gap-3">
          <Link
            href="/dashboard/people"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#7a6957] hover:text-brand-500"
          >
            <ArrowLeft className="h-4 w-4" />
            Your people
          </Link>
          <Link
            href="/dashboard/people"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-[#7a6957] hover:bg-black/5 hover:text-[#17130F]"
            aria-label="Exit family management"
          >
            <X className="h-4 w-4" />
            Exit
          </Link>
        </div>
        <p className="text-[11px] font-extrabold tracking-[0.12em] text-[#8A7B67]">SAFETY NETWORK</p>
        <h1 className="mt-1 text-[28px] font-extrabold tracking-tight text-[#17130F]">Your family group</h1>
        <p className="mt-1 max-w-[66ch] text-sm text-[#5C5245]">
          Guardians can respond for a protected person. Emergency contacts are called first on SOS.
        </p>
      </div>

      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <div className="space-y-3 rounded-2xl border border-surface-border bg-surface-card p-4">
          <p className="text-sm font-bold text-[#17130F]">Create family</p>
          {atFamilyLimit ? (
            <p className="text-sm text-[#7a6957]">
              Free plan includes 1 family group. Edit or delete your existing group below, or{' '}
              <Link href="/dashboard/subscription" className="font-bold text-brand-600">
                upgrade
              </Link>{' '}
              for more.
            </p>
          ) : (
            <>
              <p className="text-sm text-[#7a6957]">
                Share QR tags with people you trust. Kids and pets are added by name, not email.
              </p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && createFamily()}
                placeholder="New family name"
                className="w-full rounded-xl border border-[#E3D8C6] bg-[#FBF7F1] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[#9d8c7a]"
              />
              <button
                type="button"
                onClick={createFamily}
                disabled={creating || !name.trim()}
                className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {creating ? 'Creating…' : 'Create family'}
              </button>
            </>
          )}
        </div>

        {loading ? (
          <p className="text-sm text-[#7a6957]">Loading…</p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-10 text-center">
            <Users className="mx-auto h-10 w-10 text-brand-500" />
            <p className="mt-3 font-semibold text-[var(--text-primary)]">No family groups</p>
            <p className="mt-1 text-sm text-[#7a6957]">
              Create a group, then add kids by name and invite other adults by email.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((f) => {
              const canManage =
                f.role?.toLowerCase() === 'owner' ||
                (!!user?.id && f.ownerId === user.id);
              return (
                <div
                  key={f.familyId}
                  className="rounded-xl border border-surface-border bg-surface-card p-4"
                >
                  {renamingId === f.familyId ? (
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void saveRename(f.familyId)}
                        className="min-w-0 flex-1 rounded-xl border border-[#E3D8C6] bg-[#FBF7F1] px-3 py-2 text-sm font-semibold text-[var(--text-primary)]"
                        autoFocus
                      />
                      <button
                        type="button"
                        disabled={savingRename || !renameValue.trim()}
                        onClick={() => void saveRename(f.familyId)}
                        className="rounded-xl bg-brand-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold text-[#7a6957]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => openFamily(f.familyId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="font-semibold text-[var(--text-primary)]">{f.familyName}</p>
                        <p className="mt-0.5 text-xs capitalize text-[#7a6957]">{f.role}</p>
                      </button>
                      {canManage ? (
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(f.familyId);
                              setRenameValue(f.familyName);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#5C5245] hover:bg-black/5"
                            aria-label={`Rename ${f.familyName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === f.familyId}
                            onClick={() => void deleteFamily(f.familyId, f.familyName)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-40"
                            aria-label={`Delete ${f.familyName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {deletingId === f.familyId ? '…' : 'Delete'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
