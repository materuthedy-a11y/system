'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Eye, ImagePlus, Loader2, MapPin, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { authAPI, getApiError, type AccountProfile } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { notify, useToastedError, useToastedFieldErrors } from '@/components/ui/AppToaster';
import { FormField } from '@/components/ui/forms/field';
import { Input } from '@/components/ui/forms/input';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatBusinessDateTime } from '@/lib/format/businessDate';
import {
  blobToDataUrl,
  canvasToBlob,
  encodeImageUnderLimit,
  isSupportedImageFile,
  loadImage,
  MAX_PROFILE_IMAGE_BYTES,
  MAX_PROFILE_IMAGE_SOURCE_BYTES,
} from '@/lib/images/encode';

/** Cover photos are stored as a 3:1 banner, cropped from the centre. */
const COVER_WIDTH = 1800;
const COVER_HEIGHT = 600;

async function prepareCover(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.max(COVER_WIDTH / image.naturalWidth, COVER_HEIGHT / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const canvas = document.createElement('canvas');
    canvas.width = COVER_WIDTH;
    canvas.height = COVER_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare this image.');
    context.drawImage(image, (COVER_WIDTH - width) / 2, (COVER_HEIGHT - height) / 2, width, height);
    const blob = (await canvasToBlob(canvas, 'image/webp', 0.9)) ?? null;
    if (blob && blob.type === 'image/webp' && blob.size <= MAX_PROFILE_IMAGE_BYTES) return blob;
    return encodeImageUnderLimit(canvas, COVER_WIDTH, COVER_HEIGHT);
  } finally {
    URL.revokeObjectURL(url);
  }
}

type AvatarState = { url: string | null; busy: boolean };
type Fields = { firstName: string; lastName: string; phone: string };

// Same rules as the API (UpdateProfileDto) so the user sees the problem before saving.
const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,28}[0-9]$/;

function validate(values: Fields): Partial<Record<keyof Fields, string>> {
  const errors: Partial<Record<keyof Fields, string>> = {};
  const first = values.firstName.trim();
  const last = values.lastName.trim();
  const phone = values.phone.trim();
  if (first.length < 2) errors.firstName = 'First name must be at least 2 characters';
  else if (first.length > 80) errors.firstName = 'First name must be at most 80 characters';
  if (last.length < 2) errors.lastName = 'Last name must be at least 2 characters';
  else if (last.length > 80) errors.lastName = 'Last name must be at most 80 characters';
  if (phone && (phone.length > 30 || !PHONE_PATTERN.test(phone))) errors.phone = 'Enter a valid phone number, e.g. +255 712 345 678';
  return errors;
}

/** Match an API validation message to the field it belongs to. */
function fieldOf(message: string): keyof Fields | null {
  if (/^first name/i.test(message)) return 'firstName';
  if (/^last name/i.test(message)) return 'lastName';
  if (/phone/i.test(message)) return 'phone';
  return null;
}

function initials(first?: string, last?: string) {
  return `${first?.[0] || ''}${last?.[0] || ''}`.toUpperCase() || 'U';
}

/** The photo itself is handled by the dashboard layout (one upload flow for the whole app). */
function sendAvatarAction(action: 'change' | 'remove' | 'view' | 'sync') {
  window.dispatchEvent(new CustomEvent('mizania:avatar-action', { detail: { action } }));
}

/** Account → Profile: the signed-in user's own name, phone and photo. */
export function ProfilePanel() {
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [values, setValues] = useState<Fields>({ firstName: '', lastName: '', phone: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [avatar, setAvatar] = useState<AvatarState>({ url: null, busy: false });
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const coverInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useToastedError();
  const [fieldErrors, setFieldErrors] = useToastedFieldErrors();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await authAPI.getAccountProfile();
      setProfile(result);
      setValues({ firstName: result.firstName || '', lastName: result.lastName || '', phone: result.phone || '' });
      setError('');
    } catch (cause) {
      setError(getApiError(cause, 'Could not load your account details.'));
    } finally {
      setLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<AvatarState>).detail;
      if (detail) setAvatar({ url: detail.url || null, busy: Boolean(detail.busy) });
    };
    window.addEventListener('mizania:avatar-state', onState);
    sendAvatarAction('sync');
    return () => window.removeEventListener('mizania:avatar-state', onState);
  }, []);

  const coverKey = profile?.coverPhoto ?? null;
  useEffect(() => {
    if (!coverKey) {
      setCoverUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    authAPI
      .getCoverPhoto()
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setCoverUrl(objectUrl);
      })
      .catch(() => {
        if (active) setCoverUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [coverKey]);

  async function changeCover(file?: File) {
    if (coverInput.current) coverInput.current.value = '';
    if (!file || !profile) return;
    if (!isSupportedImageFile(file)) {
      notify.error('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_PROFILE_IMAGE_SOURCE_BYTES) {
      notify.error('Cover photos must be 10 MB or smaller.');
      return;
    }
    setCoverBusy(true);
    try {
      const result = await authAPI.updateCoverPhoto(await blobToDataUrl(await prepareCover(file)));
      setProfile((current) => (current ? { ...current, coverPhoto: result.coverPhoto } : current));
      notify.success('Cover photo updated.');
    } catch (cause) {
      setError(getApiError(cause, cause instanceof Error ? cause.message : 'Could not update your cover photo.'));
    } finally {
      setCoverBusy(false);
    }
  }

  async function removeCover() {
    if (!profile?.coverPhoto) return;
    setCoverBusy(true);
    try {
      await authAPI.updateCoverPhoto('');
      setProfile((current) => (current ? { ...current, coverPhoto: null } : current));
      notify.success('Cover photo removed.');
    } catch (cause) {
      setError(getApiError(cause, 'Could not remove your cover photo.'));
    } finally {
      setCoverBusy(false);
    }
  }

  const saved = {
    firstName: profile?.firstName || '',
    lastName: profile?.lastName || '',
    phone: profile?.phone || '',
  };
  const dirty =
    values.firstName.trim() !== saved.firstName ||
    values.lastName.trim() !== saved.lastName ||
    values.phone.trim() !== saved.phone;

  function setField(key: keyof Fields, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    if (fieldErrors[key]) setFieldErrors((current) => ({ ...current, [key]: '' }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!profile || saving) return;
    const problems = validate(values);
    if (Object.keys(problems).length) {
      setFieldErrors(problems as Record<string, string>);
      return;
    }
    setFieldErrors({});
    // Send only what changed so the audit log shows exactly what the user edited.
    const changes: { firstName?: string; lastName?: string; phone?: string } = {};
    if (values.firstName.trim() !== saved.firstName) changes.firstName = values.firstName.trim();
    if (values.lastName.trim() !== saved.lastName) changes.lastName = values.lastName.trim();
    if (values.phone.trim() !== saved.phone) changes.phone = values.phone.trim();
    if (!Object.keys(changes).length) return;
    setSaving(true);
    try {
      const result = await authAPI.updateAccountProfile(changes);
      setProfile({ ...profile, firstName: result.firstName, lastName: result.lastName, phone: result.phone, name: result.name });
      setValues({ firstName: result.firstName, lastName: result.lastName, phone: result.phone || '' });
      if (user) updateUser({ ...user, firstName: result.firstName, lastName: result.lastName, name: result.name });
      notify.success('Your profile was updated.');
    } catch (cause) {
      const message = getApiError(cause, 'Could not save your profile.');
      const byField: Record<string, string> = {};
      for (const part of message.split('. ')) {
        const key = fieldOf(part);
        if (key && !byField[key]) byField[key] = part.replace(/\.$/, '');
      }
      if (Object.keys(byField).length) setFieldErrors(byField);
      else setError(message);
    } finally {
      setSaving(false);
    }
  }

  const displayName = `${values.firstName || profile?.firstName || ''} ${values.lastName || profile?.lastName || ''}`.trim();
  const card = 'rounded-2xl border border-[var(--border-1)] bg-white shadow-sm dark:border-white/10 dark:bg-[var(--surface-0)]';
  const actionButton =
    'inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-1)] px-3 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:text-white/80 dark:hover:bg-white/[0.06]';

  if (loading && !profile) {
    return (
      <div className="space-y-5" aria-busy="true">
        <span className="sr-only" role="status">Loading your profile</span>
        <div className={`${card} flex items-center gap-4 p-5`}>
          <Skeleton className="h-20 w-20 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
        </div>
        <div className={`${card} space-y-4 p-5`}>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className={`${card} p-6 text-center`}>
        <p className="text-sm font-semibold text-[var(--text-1)]">Your account details could not be loaded.</p>
        {error ? <p className="mt-1 text-sm text-[var(--text-3)]">{error}</p> : null}
        <button type="button" onClick={() => void load()} className={`${actionButton} mt-4`}>
          Try again
        </button>
      </div>
    );
  }

  const roles = profile.roles?.length ? profile.roles : [];

  return (
    <div className="space-y-5">
      <section className={`${card} overflow-hidden`}>
        {/* Cover: the user's chosen cover photo; otherwise their profile photo blurred; otherwise brand gradient. */}
        <div className="relative h-32 overflow-hidden sm:h-44">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt="Your cover photo" className="absolute inset-0 h-full w-full object-cover" />
          ) : avatar.url ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar.url} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl saturate-150" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/5 via-black/10 to-black/45" aria-hidden="true" />
            </>
          ) : (
            <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,#ffb066_0%,transparent_55%),radial-gradient(circle_at_80%_10%,#ff7600_0%,transparent_60%),linear-gradient(135deg,#ff8a1f,#c24e00)]" />
          )}
          {coverBusy ? (
            <span className="absolute inset-0 grid place-items-center bg-black/35" role="status" aria-label="Updating cover photo">
              <Loader2 size={22} className="animate-spin text-white" />
            </span>
          ) : null}
          <div className="absolute right-3 top-3 flex gap-2">
            <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose cover photo" onChange={(event) => void changeCover(event.target.files?.[0])} />
            <button
              type="button"
              disabled={coverBusy}
              onClick={() => coverInput.current?.click()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-black/45 px-3 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-black/60 disabled:opacity-50"
            >
              <ImagePlus size={15} /> {profile.coverPhoto ? 'Change cover' : 'Add cover'}
            </button>
            {profile.coverPhoto ? (
              <button
                type="button"
                disabled={coverBusy}
                onClick={() => void removeCover()}
                aria-label="Remove cover photo"
                className="grid h-9 w-9 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md transition hover:bg-black/60 disabled:opacity-50"
              >
                <Trash2 size={15} />
              </button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col items-center px-5 pb-6 text-center">
          <div className="relative -mt-14 h-28 w-28 shrink-0 rounded-full bg-white p-1 shadow-lg dark:bg-[var(--surface-0)]">
            {avatar.url ? (
              <button type="button" onClick={() => sendAvatarAction('view')} className="block h-full w-full rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff7600]" aria-label="View profile photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={avatar.url} alt="Your profile photo" className="h-full w-full rounded-full object-cover" />
              </button>
            ) : (
              <span className="grid h-full w-full place-items-center rounded-full bg-[#ff7600] text-3xl font-semibold text-white" aria-hidden="true">
                {initials(profile.firstName, profile.lastName)}
              </span>
            )}
            {avatar.busy ? (
              <span className="absolute inset-1 grid place-items-center rounded-full bg-black/45" role="status" aria-label="Updating photo">
                <Loader2 size={22} className="animate-spin text-white" />
              </span>
            ) : null}
          </div>
          <div className="mt-3 w-full min-w-0">
            <p className="truncate text-xl font-semibold text-[var(--text-1)]">{displayName || profile.email}</p>
            <p className="truncate text-sm text-[var(--text-3)]">{profile.email}</p>
            {roles.length ? (
              <p className="mt-2 flex flex-wrap justify-center gap-1.5">
                {roles.map((role) => (
                  <span key={role} className="rounded-full bg-[#ff7600]/10 px-2.5 py-0.5 text-xs font-semibold text-[#c24e00] dark:bg-[var(--accent-strong)]/15 dark:text-[var(--accent-strong)]">
                    {role}
                  </span>
                ))}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" disabled={avatar.busy} onClick={() => sendAvatarAction('change')} className={actionButton}>
                <Camera size={15} /> {avatar.url ? 'Change photo' : 'Upload photo'}
              </button>
              {avatar.url ? (
                <>
                  <button type="button" disabled={avatar.busy} onClick={() => sendAvatarAction('view')} className={actionButton}>
                    <Eye size={15} /> View
                  </button>
                  <button type="button" disabled={avatar.busy} onClick={() => sendAvatarAction('remove')} className={`${actionButton} hover:text-red-600`}>
                    <Trash2 size={15} /> Remove
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Desktop: details and access side by side so the page uses its full width. */}
      <div className="grid items-start gap-5 xl:grid-cols-3">
      <form onSubmit={submit} noValidate className={`${card} xl:col-span-2`}>
        <div className="border-b border-[var(--border-1)] px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2">
            <UserRound size={17} className="text-[#c24e00] dark:text-[var(--accent-strong)]" />
            <h2 className="text-lg font-semibold text-[var(--text-1)]">Personal details</h2>
          </div>
          <p className="mt-1 text-sm leading-6 text-[var(--text-3)]">Your name appears on receipts, approvals and the activity log.</p>
        </div>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <FormField label="First name" htmlFor="profile-first-name" required error={fieldErrors.firstName}>
            {(control) => (
              <Input {...control} value={values.firstName} maxLength={80} autoComplete="given-name" invalid={Boolean(fieldErrors.firstName)} onChange={(event) => setField('firstName', event.target.value)} />
            )}
          </FormField>
          <FormField label="Last name" htmlFor="profile-last-name" required error={fieldErrors.lastName}>
            {(control) => (
              <Input {...control} value={values.lastName} maxLength={80} autoComplete="family-name" invalid={Boolean(fieldErrors.lastName)} onChange={(event) => setField('lastName', event.target.value)} />
            )}
          </FormField>
          <FormField label="Phone number" htmlFor="profile-phone" helperText="Optional. Used for SMS notifications when enabled." error={fieldErrors.phone}>
            {(control) => (
              <Input {...control} type="tel" inputMode="tel" value={values.phone} maxLength={30} autoComplete="tel" placeholder="+255 712 345 678" invalid={Boolean(fieldErrors.phone)} onChange={(event) => setField('phone', event.target.value)} />
            )}
          </FormField>
          <FormField label="Email" htmlFor="profile-email" helperText="Ask the business owner to change your sign-in email.">
            {(control) => <Input {...control} value={profile.email} readOnly disabled />}
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-1)] px-5 py-3 dark:border-white/10">
          {dirty ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setValues(saved);
                setFieldErrors({});
              }}
              className={actionButton}
            >
              Discard
            </button>
          ) : null}
          <button
            type="submit"
            disabled={!dirty || saving}
            className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-[#ff7600] px-4 text-sm font-semibold text-white hover:bg-[#e56a00] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : null}
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>

      <section className={card}>
        <div className="border-b border-[var(--border-1)] px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2">
            <ShieldCheck size={17} className="text-[#c24e00] dark:text-[var(--accent-strong)]" />
            <h2 className="text-lg font-semibold text-[var(--text-1)]">Access</h2>
          </div>
          <p className="mt-1 text-sm leading-6 text-[var(--text-3)]">Managed by the business owner in Settings → Team access.</p>
        </div>
        <dl className="grid gap-x-6 gap-y-4 px-5 py-5 text-sm sm:grid-cols-2 xl:grid-cols-1">
          <div>
            <dt className="text-[var(--text-3)]">Business</dt>
            <dd className="mt-0.5 font-medium text-[var(--text-1)]">{profile.businessName || user?.businessName || '—'}</dd>
          </div>
          <div>
            <dt className="text-[var(--text-3)]">Role</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {roles.length
                ? roles.map((role) => (
                    <span key={role} className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-2)] dark:bg-white/[0.07] dark:text-white/80">
                      {role}
                    </span>
                  ))
                : <span className="font-medium text-[var(--text-1)]">—</span>}
            </dd>
          </div>
          <div className="sm:col-span-2 xl:col-span-1">
            <dt className="flex items-center gap-1.5 text-[var(--text-3)]"><MapPin size={14} /> Locations</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {profile.allLocations ? (
                <span className="font-medium text-[var(--text-1)]">All locations</span>
              ) : profile.locations.length ? (
                profile.locations.map((name) => (
                  <span key={name} className="rounded-full border border-[var(--border-1)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-2)] dark:border-white/10 dark:text-white/80">
                    {name}
                  </span>
                ))
              ) : (
                <span className="font-medium text-[var(--text-1)]">No location assigned</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--text-3)]">Member since</dt>
            <dd className="mt-0.5 font-medium text-[var(--text-1)]">{profile.memberSince ? formatBusinessDateTime(profile.memberSince) : '—'}</dd>
          </div>
          <div>
            <dt className="text-[var(--text-3)]">Last sign-in</dt>
            <dd className="mt-0.5 font-medium text-[var(--text-1)]">{profile.lastSignIn ? formatBusinessDateTime(profile.lastSignIn) : '—'}</dd>
          </div>
        </dl>
      </section>
      </div>
    </div>
  );
}
