'use client';

import { ChangeEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from 'next-themes';
import { Check, GlassWater, ImagePlus, Monitor, Moon, Sun, Trash2, X } from 'lucide-react';
import { notify } from '@/components/ui/AppToaster';
import { useScrollLock } from '@/components/ui/useScrollLock';

const PHOTO_KEY = 'genuine.theme.photo.image';
const PHOTO_ENABLED_KEY = 'genuine.theme.photo.enabled';
const GLASS_KEY = 'genuine.theme.photo.glass.v2';
const DEFAULT_GLASS = 82;

type Appearance = 'light' | 'dark' | 'system' | 'glass';

const options: Array<{ value: Appearance; label: string; hint: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', hint: 'Bright and clear', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Easy on the eyes', icon: Moon },
  { value: 'system', label: 'System', hint: 'Follows this device', icon: Monitor },
  { value: 'glass', label: 'Glass', hint: 'Frosted, with a photo', icon: GlassWater },
];

function readImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The selected image could not be opened.'));
    };
    image.src = url;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the image.')));
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
  });
}

/** Miniature of the workspace (sidebar, top bar, content) drawn in each theme's colours. */
function Preview({ value, photo }: { value: Appearance; photo: string }) {
  const light = { bg: '#f6f7f2', side: '#ffffff', bar: '#ffffff', line: '#dfe2da', accent: '#ff7600' };
  const dark = { bg: '#15181d', side: '#1b1f25', bar: '#1f242b', line: '#3a404a', accent: '#ff8a26' };
  const scene = (c: typeof light, extra = '') => (
    <span className={`absolute inset-0 flex ${extra}`} style={{ background: c.bg }}>
      <span className="h-full w-[26%]" style={{ background: c.side, borderRight: `1px solid ${c.line}` }}>
        <span className="mx-1.5 mt-2 block h-1.5 w-2/3 rounded-full" style={{ background: c.accent }} />
        <span className="mx-1.5 mt-1.5 block h-1 w-1/2 rounded-full" style={{ background: c.line }} />
        <span className="mx-1.5 mt-1 block h-1 w-3/5 rounded-full" style={{ background: c.line }} />
      </span>
      <span className="flex-1">
        <span className="block h-3 border-b" style={{ background: c.bar, borderColor: c.line }} />
        <span className="mx-2 mt-2 block h-1.5 w-1/2 rounded-full" style={{ background: c.line }} />
        <span className="mx-2 mt-1.5 block h-5 rounded" style={{ background: c.side, border: `1px solid ${c.line}` }} />
      </span>
    </span>
  );
  if (value === 'light') return scene(light);
  if (value === 'dark') return scene(dark);
  if (value === 'system')
    return (
      <>
        {scene(light)}
        <span className="absolute inset-0" style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}>
          {scene(dark)}
        </span>
      </>
    );
  return (
    <span
      className="absolute inset-0 flex items-end gap-1 p-1.5"
      style={{
        background: photo
          ? `center / cover no-repeat url("${photo}")`
          : 'radial-gradient(ellipse at 30% 20%, #5a6070 0%, transparent 55%), radial-gradient(ellipse at 75% 80%, #7a6450 0%, transparent 50%), linear-gradient(135deg, #1b1e26, #2a2c36)',
      }}
    >
      <span className="h-[70%] w-[26%] rounded border border-white/20 bg-white/15 backdrop-blur-sm" />
      <span className="h-[70%] flex-1 rounded border border-white/20 bg-white/15 backdrop-blur-sm" />
    </span>
  );
}

export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState('');
  const [photoEnabled, setPhotoEnabled] = useState(false);
  const [glass, setGlass] = useState(DEFAULT_GLASS);
  const [savingImage, setSavingImage] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  useScrollLock(open, dialogRef);

  useEffect(() => {
    setMounted(true);
    try {
      setPhoto(localStorage.getItem(PHOTO_KEY) || '');
      setPhotoEnabled(localStorage.getItem(PHOTO_ENABLED_KEY) === 'true');
      setGlass(Number(localStorage.getItem(GLASS_KEY)) || DEFAULT_GLASS);
    } catch {
      /* Theme selection remains usable when storage is unavailable. */
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const html = document.documentElement;
    if (photoEnabled) {
      html.dataset.photoTheme = 'true';
      html.style.setProperty('--photo-glass-opacity', String(Math.min(0.98, Math.max(0.55, glass / 100))));
      if (photo) html.style.setProperty('--photo-background-image', `url("${photo}")`);
      else html.style.removeProperty('--photo-background-image');
    } else {
      delete html.dataset.photoTheme;
      html.style.removeProperty('--photo-glass-opacity');
      html.style.removeProperty('--photo-background-image');
    }
  }, [mounted, photoEnabled, photo, glass]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !dialogRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const active: Appearance = photoEnabled ? 'glass' : theme === 'system' ? 'system' : resolvedTheme === 'dark' ? 'dark' : 'light';

  const select = (value: Appearance) => {
    const usePhoto = value === 'glass';
    setPhotoEnabled(usePhoto);
    try {
      localStorage.setItem(PHOTO_ENABLED_KEY, String(usePhoto));
    } catch {
      /* In-memory theme still works. */
    }
    // Glass is built on the dark palette (frosted dark surfaces over the photo).
    setTheme(usePhoto ? 'dark' : value);
  };

  const onRadioKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    select(options[next].value);
    optionRefs.current[next]?.focus();
  };

  const handleImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify.error('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      notify.error('Choose an image smaller than 12 MB.');
      return;
    }
    setSavingImage(true);
    try {
      const image = await readImage(file);
      const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Your browser could not prepare this image.');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      let blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.78));
      if (!blob) throw new Error('Your browser could not prepare this image.');
      if (blob.size > 1_500_000) blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.56));
      if (!blob || blob.size > 1_500_000) throw new Error('This image is still too large. Choose a lighter image.');
      const data = await blobToDataUrl(blob);
      localStorage.setItem(PHOTO_KEY, data);
      setPhoto(data);
      select('glass');
      notify.success('Background photo saved on this device.');
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Could not save this image.');
    } finally {
      setSavingImage(false);
    }
  };

  const updateGlass = (value: number) => {
    setGlass(value);
    try {
      localStorage.setItem(GLASS_KEY, String(value));
    } catch {
      /* Keep this session setting in memory. */
    }
  };

  const ActiveIcon = options.find((option) => option.value === active)?.icon ?? Sun;
  const activeLabel = options.find((option) => option.value === active)?.label ?? 'Light';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`Appearance: ${activeLabel}`}
        title="Appearance"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        disabled={!mounted}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#e8e9e5] bg-white text-[#4f544c] transition hover:bg-[#f1f2ee] disabled:opacity-70 dark:border-[var(--border-2)] dark:bg-[var(--surface-1)] dark:text-[var(--text-1)] dark:hover:bg-[var(--surface-2)] sm:h-10 sm:w-10"
      >
        <ActiveIcon size={17} aria-hidden="true" />
      </button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <>
        <div
          aria-hidden="true"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[79] bg-[rgb(10_14_12/0.28)] backdrop-blur-[2px] dark:bg-black/45"
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Appearance"
          className="fixed inset-x-3 top-[76px] z-[80] flex max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-2)] bg-white text-[var(--text-1)] shadow-[0_28px_90px_rgba(8,18,14,0.38)] ring-1 ring-black/5 dark:border-white/15 dark:bg-[var(--surface-1)] dark:ring-white/10 sm:inset-x-auto sm:right-3 sm:w-[360px]"
        >
          <span aria-hidden="true" className="h-[3px] shrink-0 bg-gradient-to-r from-[#ff7600] via-[#ff9a3d] to-[#ffb877]" />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Appearance</p>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">Choose how Mizania looks on this device.</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close appearance settings"
              className="rounded-lg p-1 text-[var(--text-3)] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X size={16} />
            </button>
          </div>

          <div role="radiogroup" aria-label="Theme" className="mt-4 grid grid-cols-2 gap-3">
            {options.map(({ value, label, hint, icon: Icon }, index) => {
              const selected = active === value;
              return (
                <button
                  key={value}
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => select(value)}
                  onKeyDown={(event) => onRadioKeyDown(event, index)}
                  className={`group rounded-xl border p-1.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600] ${
                    selected
                      ? 'border-[#ff7600] ring-2 ring-[#ff7600]/20'
                      : 'border-[var(--border-1)] hover:border-[#ffb27a] dark:border-white/10 dark:hover:border-[#ff8a26]/60'
                  }`}
                >
                  <span className="relative block aspect-[16/10] overflow-hidden rounded-lg border border-black/5 dark:border-white/10">
                    <Preview value={value} photo={photo} />
                    {selected ? (
                      <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#ff7600] text-white shadow">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5 px-1 text-sm font-semibold">
                    <Icon size={14} className={selected ? 'text-[#ff7600]' : 'text-[var(--text-3)]'} />
                    {label}
                  </span>
                  <span className="block px-1 pb-0.5 text-xs text-[var(--text-3)]">{hint}</span>
                </button>
              );
            })}
          </div>

          {active === 'glass' ? (
            <div className="mt-4 space-y-4 rounded-xl border border-[var(--border-1)] p-3 dark:border-white/10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold">Background photo</p>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">Stays on this device. JPG, PNG or WebP.</p>
                </div>
                {photo ? (
                  <button
                    type="button"
                    aria-label="Remove background photo"
                    title="Remove background photo"
                    onClick={() => {
                      localStorage.removeItem(PHOTO_KEY);
                      setPhoto('');
                    }}
                    className="rounded-lg p-2 text-[var(--text-3)] hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                  >
                    <Trash2 size={15} />
                  </button>
                ) : null}
              </div>
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label="Choose background photo"
                onChange={(event) => void handleImage(event)}
              />
              <button
                type="button"
                disabled={savingImage}
                onClick={() => inputRef.current?.click()}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-1)] px-3 text-sm font-semibold transition hover:bg-[var(--surface-2)] disabled:opacity-60 dark:border-white/15 dark:hover:bg-white/[0.06]"
              >
                <ImagePlus size={15} />
                {savingImage ? 'Preparing photo…' : photo ? 'Change photo' : 'Choose a photo'}
              </button>
              <label className="block">
                <span className="flex justify-between text-xs font-semibold">
                  <span>Glass strength</span>
                  <span>{glass}%</span>
                </span>
                <input
                  aria-label="Glass strength"
                  className="mt-2 w-full accent-[#ff7600]"
                  type="range"
                  min="55"
                  max="98"
                  value={glass}
                  onChange={(event) => updateGlass(Number(event.target.value))}
                />
                <span className="mt-1 flex justify-between text-xs text-[var(--text-3)]">
                  <span>See more photo</span>
                  <span>Easier to read</span>
                </span>
              </label>
            </div>
          ) : null}

          <p className="mt-3 text-xs text-[var(--text-3)]">
            {active === 'system'
              ? `Following this device — currently ${resolvedTheme === 'dark' ? 'dark' : 'light'}.`
              : 'Saved on this device only.'}
          </p>
          </div>
        </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
