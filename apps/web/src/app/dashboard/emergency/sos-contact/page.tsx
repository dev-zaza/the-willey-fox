'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Shield, UserPlus } from 'lucide-react';
import { emergency, users as usersApi, type EmergencyContactRecord } from '@/lib/api';

type FoundUser = { id: string; firstName: string; lastName: string; email: string };

export default function SosContactPage() {
  const [contacts, setContacts] = useState<EmergencyContactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FoundUser[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    emergency
      .listContacts()
      .then(setContacts)
      .catch((e: { message?: string }) => setError(e?.message ?? 'Could not load contacts'))
      .finally(() => setLoading(false));
  }, []);

  async function setPrimary(id: string) {
    setSavingId(id);
    setError('');
    try {
      await emergency.setPrimaryContact(id);
      setContacts((prev) => prev.map((c) => ({ ...c, isPrimarySos: c.id === id })));
    } catch (e: any) {
      setError(e?.message ?? 'Could not set primary contact');
    } finally {
      setSavingId(null);
    }
  }

  async function search() {
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setError('');
    try {
      setSearchResults(await usersApi.search(searchQuery.trim()));
    } catch (e: any) {
      setError(e?.message ?? 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function addContact(userId: string) {
    setError('');
    try {
      const contact = await emergency.addContact({ contactUserId: userId });
      setContacts((prev) => [contact, ...prev.filter((c) => c.id !== contact.id)]);
      setSearchQuery('');
      setSearchResults([]);
      setAdding(false);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to add contact');
    }
  }

  const accepted = contacts.filter((c) => c.status === 'accepted');
  const pending = contacts.filter((c) => c.status === 'pending');
  const primary = accepted.find((c) => c.isPrimarySos);

  return (
    <div className="min-h-screen w-full bg-[#F1E7D8] px-4 py-6 lg:px-10 lg:py-8">
      <div className="w-full max-w-2xl space-y-6">
        <div>
          <Link href="/dashboard/profile" className="text-sm font-semibold text-[#7a6957] hover:text-brand-500">
            ← Account
          </Link>
          <h1 className="mt-2 text-2xl font-extrabold text-[#17130F]">SOS primary contact</h1>
          <p className="mt-1 max-w-lg text-sm leading-6 text-[#5C5245]">
            This person is alerted first when you send an SOS. Every other accepted contact is still notified.
          </p>
        </div>

        {error && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
        )}

        {loading && <p className="text-sm text-[#7a6957]">Loading…</p>}

        {!loading && primary?.contact && (
          <div className="flex items-center gap-3 rounded-2xl bg-[#E8F5EE] px-4 py-3">
            <Shield className="h-5 w-5 flex-shrink-0 text-[#2F7D4A]" />
            <p className="text-sm text-[#17130F]">
              <span className="font-bold">
                {primary.contact.firstName} {primary.contact.lastName}
              </span>{' '}
              is called first.
            </p>
          </div>
        )}

        {!loading && accepted.length > 0 && (
          <section className="space-y-2">
            <p className="text-[11px] font-extrabold tracking-[0.12em] text-[#8A7B67]">CHOOSE WHO IS FIRST</p>
            <div className="overflow-hidden rounded-2xl border border-[#E3D8C6] bg-white">
              {accepted.map((c, index) => {
                const name = c.contact ? `${c.contact.firstName} ${c.contact.lastName}` : 'Unknown';
                const initials = c.contact
                  ? `${c.contact.firstName?.[0] ?? ''}${c.contact.lastName?.[0] ?? ''}`.toUpperCase()
                  : '?';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (!c.isPrimarySos) void setPrimary(c.id);
                    }}
                    disabled={savingId !== null}
                    className={`flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-[#FBF7F1] disabled:opacity-60 ${
                      index < accepted.length - 1 ? 'border-b border-[#E3D8C6]' : ''
                    }`}
                  >
                    <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#FFF3EE] text-sm font-bold text-brand-500">
                      {initials}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-[#17130F]">{name}</span>
                      <span className="block truncate text-xs text-[#8A7B67]">{c.contact?.email}</span>
                    </span>
                    {c.isPrimarySos ? (
                      <span className="flex-shrink-0 rounded-full bg-[#17130F] px-2.5 py-1 text-[11px] font-bold text-white text-white-force">
                        Primary
                      </span>
                    ) : (
                      <span className="flex-shrink-0 text-xs font-bold text-brand-500">
                        {savingId === c.id ? 'Saving…' : 'Set primary'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {!loading && pending.length > 0 && (
          <section className="space-y-2">
            <p className="text-[11px] font-extrabold tracking-[0.12em] text-[#8A7B67]">WAITING TO ACCEPT</p>
            <div className="overflow-hidden rounded-2xl border border-[#E3D8C6] bg-white">
              {pending.map((c, index) => {
                const name = c.contact ? `${c.contact.firstName} ${c.contact.lastName}` : 'Unknown';
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-3 px-4 py-3.5 ${
                      index < pending.length - 1 ? 'border-b border-[#E3D8C6]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#17130F]">{name}</p>
                      <p className="text-xs text-[#8A7B67]">
                        {c.isRequester ? 'They need to accept before you can choose them.' : 'Accept this invite from Emergency.'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {!loading && accepted.length === 0 && !adding && (
          <div className="rounded-2xl border border-[#E3D8C6] bg-white px-6 py-10 text-center">
            <Shield className="mx-auto mb-3 h-10 w-10 text-[#C4B6A2]" />
            <p className="font-extrabold text-[#17130F]">No one to choose yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-[#8A7B67]">
              {pending.length > 0
                ? 'Your invites are still pending. You can pick a primary contact after someone accepts.'
                : 'Add a Wileyfox user as an emergency contact. After they accept, they can be the person called first.'}
            </p>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-bold text-white text-white-force hover:bg-brand-600"
            >
              <UserPlus className="h-4 w-4" />
              Add emergency contact
            </button>
          </div>
        )}

        {!loading && accepted.length > 0 && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-2 text-sm font-bold text-brand-500 hover:text-brand-600"
          >
            <UserPlus className="h-4 w-4" />
            Add someone else
          </button>
        )}

        {!loading && adding && (
          <section className="space-y-3 rounded-2xl border border-[#E3D8C6] bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-bold text-[#17130F]">Add an emergency contact</p>
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setSearchQuery('');
                  setSearchResults([]);
                }}
                className="text-xs font-bold text-[#8A7B67]"
              >
                Cancel
              </button>
            </div>
            <p className="text-sm text-[#5C5245]">
              Search for someone already on Wileyfox. They have to accept before you can set them as primary.
            </p>
            <div className="flex gap-2">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void search();
                }}
                placeholder="Name or email"
                className="flex-1 rounded-xl border border-[#E3D8C6] bg-white px-3 py-2.5 text-sm text-[#17130F] placeholder:text-[#8A7B67] focus:border-brand-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void search()}
                disabled={searching || searchQuery.trim().length < 2}
                className="rounded-xl bg-[#17130F] px-4 py-2.5 text-sm font-bold text-white text-white-force disabled:opacity-40"
              >
                {searching ? '…' : 'Search'}
              </button>
            </div>
            {searchResults.map((u) => (
              <div key={u.id} className="flex items-center gap-3 rounded-xl border border-[#E3D8C6] px-3 py-2.5">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#FFF3EE] text-xs font-bold text-brand-500">
                  {u.firstName[0]}
                  {u.lastName[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[#17130F]">
                    {u.firstName} {u.lastName}
                  </span>
                  <span className="block truncate text-xs text-[#8A7B67]">{u.email}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void addContact(u.id)}
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg bg-[#FFF3EE] px-2.5 py-1.5 text-xs font-bold text-brand-500"
                >
                  <UserPlus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            ))}
            {searchResults.length === 0 && searchQuery.trim().length >= 2 && !searching && (
              <p className="text-center text-sm text-[#8A7B67]">No users found</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
