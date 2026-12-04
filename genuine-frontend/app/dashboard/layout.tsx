'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, KeyRound, Activity, CalendarDays, Check, ChevronDown, CircleDollarSign, Eye, FileBarChart2, ImagePlus, LayoutDashboard, LifeBuoy, LineChart, Loader2, LogOut, MapPin, Menu, Package, Receipt, Settings2, ShieldCheck, ShoppingCart, Store, Trash2, Truck, UserRound, UsersRound, Warehouse, X, type LucideIcon , HandCoins } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { authAPI, getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { RouteTransitionOverlay } from './RouteTransitionOverlay';
import { AuthLoadingOverlay } from '@/components/auth/AuthLoadingOverlay';
import { SessionTimeoutGuard } from '@/components/auth/SessionTimeoutGuard';
import { workspaceAPI, type WorkspaceLocation } from '@/lib/api/workspace';
import { readSavedLocationId, useWorkspaceStore } from '@/store/workspaceStore';
import { settingsAPI } from '@/lib/api/settings';
import { useTheme } from 'next-themes';
import { cacheBusinessDateSettings } from '@/lib/format/businessDate';
import { useBusinessProfileStore } from '@/store/businessProfileStore';
import { NotificationBadge } from '@/components/notifications/NotificationBadge';
import { FloatingUliza } from '@/components/uliza/FloatingUliza';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}><DashboardLayoutContent>{children}</DashboardLayoutContent></Suspense>;
}

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const initialize = useAuthStore((state) => state.initialize);
  const logout = useAuthStore((state) => state.logout);
  const expireSession = useAuthStore((state) => state.expireSession);
  const updateUser = useAuthStore((state) => state.updateUser);
  const syncToken = useAuthStore((state) => state.syncToken);
  const refreshProfile = useAuthStore((state) => state.refreshProfile);
  const { setTheme } = useTheme();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);
  const [avatarPreviewSize, setAvatarPreviewSize] = useState({ width: 360, height: 360, isCircle: true });
  const [avatarCropSource, setAvatarCropSource] = useState<{ url: string; width: number; height: number } | null>(null);
  const [avatarCropZoom, setAvatarCropZoom] = useState(1);
  const [avatarCropOffset, setAvatarCropOffset] = useState({ x: 0, y: 0 });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [collapsedNavGroups, setCollapsedNavGroups] = useState<Record<string, boolean>>({});
  const [isDesktop, setIsDesktop] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const activeLocation = useWorkspaceStore((state) => state.activeLocation);
  const setActiveLocation = useWorkspaceStore((state) => state.setActiveLocation);
  const clearActiveLocation = useWorkspaceStore((state) => state.clearActiveLocation);
  const businessBrand = useBusinessProfileStore((state) => state.businessId === user?.businessId ? state.brand : null);
  const setBusinessProfile = useBusinessProfileStore((state) => state.setProfile);
  const setBusinessBrand = useBusinessProfileStore((state) => state.setBrand);
  const [workspaceLogoFailed, setWorkspaceLogoFailed] = useState(false);
  const [workspaceLocations, setWorkspaceLocations] = useState<WorkspaceLocation[]>([]);
  const [pendingLocation, setPendingLocation] = useState<WorkspaceLocation | null>(null);
  const [locationsLoading, setLocationsLoading] = useState(false);
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const [locationMenuPosition, setLocationMenuPosition] = useState({ left: 12, top: 12 });
  const locationButtonRef = useRef<HTMLButtonElement>(null);
  const locationMenuRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const avatarPreviewCloseButton = useRef<HTMLButtonElement>(null);
  const avatarCropViewport = useRef<HTMLDivElement>(null);
  const avatarCropDrag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const avatarObjectUrl = useRef<string | null>(null);

  const replaceAvatarUrl = useCallback((nextUrl: string | null) => {
    if (avatarObjectUrl.current) URL.revokeObjectURL(avatarObjectUrl.current);
    avatarObjectUrl.current = nextUrl;
    setAvatarUrl(nextUrl);
  }, []);
  const compactSidebar = isDesktop && sidebarCollapsed;
  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
    if (!isDesktop) mobileMenuTriggerRef.current?.focus();
  }, [isDesktop]);
  const setMobileNavRef = useCallback((element: HTMLElement | null) => {
    mobileNavRef.current = element;
    if (element) element.inert = !isDesktop && !mobileMenuOpen;
  }, [isDesktop, mobileMenuOpen]);

  // Refresh profile on every dashboard mount so role/permission changes made
  // elsewhere (ownership transfer, role edits) take effect without re-login.
  useEffect(() => {
    if (status === 'authenticated') void refreshProfile();
  }, [status, refreshProfile]);

  useEffect(() => {
    if (!user?.businessId || (!user.permissions.includes('settings.view') && !user.permissions.includes('settings.edit'))) return;
    // Load business date/time preferences every time; apply business theme only when the user has no local override.
    let live = true;
    Promise.all([settingsAPI.getGeneral(), settingsAPI.getProfile()]).then(([settings, profile]) => {
      if (!live) return;
      setBusinessProfile(user.businessId, profile);
      cacheBusinessDateSettings({ ...settings, timezone: profile.timezone, language: profile.language, financialYear: profile.financialYear });
      if (!window.localStorage.getItem('genuine.theme')) setTheme(settings.theme.toLowerCase());
    }).catch(() => undefined);
    return () => { live = false; };
  }, [user?.businessId, user?.permissions, setTheme, setBusinessProfile]);

  useEffect(() => {
    if (!user?.businessId) return;
    let live = true;
    settingsAPI.getBrand().then((brand) => {
      if (!live) return;
      setBusinessBrand(user.businessId, brand);
      // Every member, not only those with settings.view, must see dates in the business's timezone.
      if (brand.timezone) cacheBusinessDateSettings({ timezone: brand.timezone, language: brand.language, financialYear: brand.financialYear, dateFormat: brand.dateFormat, timeFormat: brand.timeFormat, weekStartsOn: brand.weekStartsOn });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [user?.businessId, setBusinessBrand]);

  useEffect(() => { setWorkspaceLogoFailed(false); }, [businessBrand?.logoUrl]);

  useEffect(() => {
    if (!user?.businessId || !user.id) {
      setWorkspaceLocations([]);
      clearActiveLocation();
      setLocationsLoading(false);
      return;
    }
    let live = true;
    setLocationsLoading(true);
    // Never carry a previous user's/business's in-memory location into this session.
    clearActiveLocation();
    workspaceAPI.locations().then((locations) => {
      if (!live) return;
      setWorkspaceLocations(locations);
      const savedId = readSavedLocationId(user.businessId, user.id);
      const selected = locations.find((location) => location.id === savedId) || locations[0];
      if (selected) setActiveLocation(selected, user.businessId, user.id);
    }).catch(() => {
      if (live) setWorkspaceLocations([]);
    }).finally(() => {
      if (live) setLocationsLoading(false);
    });
    return () => { live = false; };
  }, [user?.businessId, user?.id, setActiveLocation, clearActiveLocation]);

  useEffect(() => { setLocationMenuOpen(false); setPendingLocation(null); }, [pathname]);

  useEffect(() => {
    if (!locationMenuOpen) return;
    const closeOnOutsideOrEscape = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') { setLocationMenuOpen(false); setPendingLocation(null); }
      if (event instanceof MouseEvent && !locationMenuRef.current?.contains(event.target as Node) && !locationButtonRef.current?.contains(event.target as Node)) { setLocationMenuOpen(false); setPendingLocation(null); }
    };
    document.addEventListener('mousedown', closeOnOutsideOrEscape);
    document.addEventListener('keydown', closeOnOutsideOrEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideOrEscape);
      document.removeEventListener('keydown', closeOnOutsideOrEscape);
    };
  }, [locationMenuOpen]);

  function toggleLocationMenu() {
    if (locationMenuOpen) {
      setLocationMenuOpen(false);
      setPendingLocation(null);
      return;
    }
    const rect = locationButtonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(330, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.right + 8, window.innerWidth - width - 12));
      const top = Math.max(12, Math.min(rect.top, window.innerHeight - 372));
      setLocationMenuPosition({ left, top });
    }
    setLocationMenuOpen(true);
  }

  useEffect(() => {
    setSidebarCollapsed(window.localStorage.getItem('genuine.dashboardSidebarCollapsed') === 'true');
    const media = window.matchMedia('(min-width: 1024px)');
    const updateViewport = () => setIsDesktop(media.matches);
    updateViewport();
    media.addEventListener('change', updateViewport);
    return () => media.removeEventListener('change', updateViewport);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen || isDesktop) return;
    const panel = mobileNavRef.current;
    if (!panel) return;
    const getFocusable = () => [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((element) => element.getClientRects().length > 0);
    mobileMenuCloseRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileMenu();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [closeMobileMenu, isDesktop, mobileMenuOpen]);

  function toggleSidebar() {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      window.localStorage.setItem('genuine.dashboardSidebarCollapsed', String(next));
      return next;
    });
  }

  useEffect(() => {
    if (status === 'loading') void initialize({ retryUnreachable: true });
  }, [status, initialize]);

  useEffect(() => {
    const sync = () => syncToken();
    window.addEventListener('genuine:token-refreshed', sync);
    return () => window.removeEventListener('genuine:token-refreshed', sync);
  }, [syncToken]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('mizania-auth');
    channel.onmessage = (event) => {
      if (event.data?.type === 'session-ended') {
        expireSession();
        router.replace('/login?reason=session-expired');
      } else if (event.data?.type === 'password-changed') {
        expireSession();
        router.replace('/login?reason=password-updated');
      } else if (event.data?.type === 'signed-out') {
        // A deliberate sign out (this tab or another): no "session expired" warning.
        expireSession();
        router.replace('/login');
      }
    };
    return () => channel.close();
  }, [expireSession, router]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (user?.avatar) {
      void authAPI.getAvatar().then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        avatarObjectUrl.current = objectUrl;
        setAvatarUrl(objectUrl);
      }).catch(() => {
        if (active) replaceAvatarUrl(null);
      });
    } else replaceAvatarUrl(null);
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        if (avatarObjectUrl.current === objectUrl) avatarObjectUrl.current = null;
      }
    };
  }, [user?.avatar, replaceAvatarUrl]);

  useEffect(() => {
    if (status === 'anonymous') router.replace('/login');
  }, [status, router]);

  useEffect(() => {
    if (!avatarPreviewOpen) return;
    const previousOverflow = document.body.style.overflow;
    const avatarTrigger = avatarButton.current;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAvatarPreviewOpen(false);
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeOnEscape);
    avatarPreviewCloseButton.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
      avatarTrigger?.focus();
    };
  }, [avatarPreviewOpen]);

  useEffect(() => {
    if (!avatarCropSource) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !avatarBusy) {
        URL.revokeObjectURL(avatarCropSource.url);
        setAvatarCropSource(null);
        if (photoInput.current) photoInput.current.value = '';
      }
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [avatarCropSource, avatarBusy]);

  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSigningOut) setLogoutConfirmOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [logoutConfirmOpen, isSigningOut]);

  async function handleLogout() {
    setLogoutConfirmOpen(false);
    setIsSigningOut(true);
    await logout();
    router.replace('/login');
  }

  async function saveAvatarBlob(blob: Blob) {
    if (!user) return;
    setAvatarBusy(true);
    try {
      const avatar = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read this image.'));
        reader.onerror = () => reject(new Error('Could not read this image.'));
        reader.readAsDataURL(blob);
      });
      const result = await authAPI.updateAvatar(avatar);
      updateUser({ ...user, avatar: result.avatar });
      setAccountMenuOpen(false);
      if (avatarCropSource) URL.revokeObjectURL(avatarCropSource.url);
      setAvatarCropSource(null);
      notify.success('Profile photo updated.');
    } catch (error) {
      notify.error(getApiError(error, error instanceof Error ? error.message : 'Could not update your profile photo.'));
    } finally {
      setAvatarBusy(false);
      if (photoInput.current) photoInput.current.value = '';
    }
  }

  async function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number) {
    if (typeof canvas.toBlob === 'function') {
      return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
    }
    try {
      return await (await fetch(canvas.toDataURL(mimeType, quality))).blob();
    } catch {
      return null;
    }
  }

  async function encodeAvatarSource(source: CanvasImageSource, sourceWidth: number, sourceHeight: number) {
    const maxAvatarBytes = 5_000_000;
    const canvas = document.createElement('canvas');
    let width = sourceWidth;
    let height = sourceHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare this image.');
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      canvas.width = width;
      canvas.height = height;
      context.drawImage(source, 0, 0, width, height);
      for (let quality = 0.95; quality >= 0.82; quality -= 0.03) {
        blob = await canvasToBlob(canvas, 'image/webp', quality);
        if (!blob || blob.type !== 'image/webp') {
          const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
          blob = jpeg?.type === 'image/jpeg' ? jpeg : await canvasToBlob(canvas, 'image/png');
        }
        if (blob && blob.size <= maxAvatarBytes) return blob;
      }
      width = Math.max(1, Math.round(width * 0.9));
      height = Math.max(1, Math.round(height * 0.9));
    }
    if (!blob || blob.size > maxAvatarBytes) throw new Error('Could not fit this photo under 5 MB. Try cropping a smaller area.');
    return blob;
  }

  async function handleAvatarChange(file?: File) {
    if (!file || !user) return;
    const supportedMime = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    const supportedExtension = /\.(jpe?g|png|webp)$/i.test(file.name);
    if (!supportedMime && !supportedExtension) {
      notify.error('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 10_000_000) {
      notify.error('Profile photos must be 10 MB or smaller.');
      return;
    }
    const temporaryUrl = URL.createObjectURL(file);
    let keepTemporaryUrl = false;
    try {
      const image = new window.Image();
      image.src = temporaryUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('This image could not be opened.'));
      });
      setAvatarCropSource({ url: temporaryUrl, width: image.naturalWidth, height: image.naturalHeight });
      setAvatarCropZoom(1);
      setAvatarCropOffset({ x: 0, y: 0 });
      setAccountMenuOpen(false);
      keepTemporaryUrl = true;
      return;
    } catch (error) {
      notify.error(getApiError(error, error instanceof Error ? error.message : 'Could not update your profile photo.'));
    } finally {
      if (!keepTemporaryUrl) URL.revokeObjectURL(temporaryUrl);
    }
  }

  async function confirmAvatarCrop() {
    if (!avatarCropSource) return;
    setAvatarBusy(true);
    try {
      const image = new window.Image();
      image.src = avatarCropSource.url;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('This image could not be opened.'));
      });
      const viewportSize = avatarCropViewport.current?.clientWidth || 320;
      const outputSize = 1200;
      const baseScale = Math.max(outputSize / image.naturalWidth, outputSize / image.naturalHeight) * avatarCropZoom;
      const drawWidth = image.naturalWidth * baseScale;
      const drawHeight = image.naturalHeight * baseScale;
      const canvas = document.createElement('canvas');
      canvas.width = outputSize;
      canvas.height = outputSize;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Your browser could not prepare this crop.');
      context.drawImage(image, (outputSize - drawWidth) / 2 + avatarCropOffset.x * (outputSize / viewportSize), (outputSize - drawHeight) / 2 + avatarCropOffset.y * (outputSize / viewportSize), drawWidth, drawHeight);
      let blob = await canvasToBlob(canvas, 'image/webp', 0.94);
      if (!blob || blob.type !== 'image/webp') {
        const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.94);
        blob = jpeg?.type === 'image/jpeg' ? jpeg : await canvasToBlob(canvas, 'image/png');
      }
      if (!blob) throw new Error('Could not create the cropped photo.');
      const finalBlob = blob.size <= 5_000_000 ? blob : await encodeAvatarSource(canvas, outputSize, outputSize);
      await saveAvatarBlob(finalBlob);
    } catch (error) {
      notify.error(getApiError(error, error instanceof Error ? error.message : 'Could not crop this profile photo.'));
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!user || !user.avatar) return;
    setAvatarBusy(true);
    try {
      await authAPI.updateAvatar('');
      updateUser({ ...user, avatar: null });
      replaceAvatarUrl(null);
      setAccountMenuOpen(false);
      notify.success('Profile photo removed.');
    } catch (error) {
      notify.error(getApiError(error, 'Could not remove your profile photo.'));
    } finally {
      setAvatarBusy(false);
    }
  }

  if (status !== 'authenticated' || !user) {
    return <AuthLoadingOverlay message="Verifying your secure session…" />;
  }

  const has = (...keys: string[]) => keys.some((key) => user.permissions.includes(key));
  const navItems: Array<{ label: string; href: string; icon: LucideIcon; active: boolean; comingSoon?: boolean }> = [
    ...(has('reports.view') ? [{ label: 'Overview', href: '/dashboard', icon: LayoutDashboard, active: pathname === '/dashboard' }] : []),
    ...(has('sales.view', 'sales.create') ? [{ label: 'Sales', href: has('sales.view') ? '/dashboard/sales/invoices' : '/dashboard/sales/invoices/new', icon: ShoppingCart, active: pathname.startsWith('/dashboard/sales') }] : []),
    ...(has('products.view', 'products.create') ? [{ label: 'Products', href: has('products.view') ? '/dashboard/products' : '/dashboard/products/new', icon: Package, active: pathname.startsWith('/dashboard/products') }] : []),
    ...(has('inventory.view', 'inventory.adjust', 'inventory.transfer') ? [{ label: 'Inventory', href: has('inventory.view') ? '/dashboard/inventory' : has('inventory.adjust') ? '/dashboard/inventory/adjustments/new' : '/dashboard/inventory/transfers/new', icon: Warehouse, active: pathname.startsWith('/dashboard/inventory') }] : []),
    ...(has('purchases.view', 'purchases.create') ? [{ label: 'Purchases', href: has('purchases.view') ? '/dashboard/purchases' : '/dashboard/purchases/orders/new', icon: Truck, active: pathname.startsWith('/dashboard/purchases') }] : []),
    ...(has('customers.view', 'customers.create') ? [{ label: 'Customers', href: has('customers.view') ? '/dashboard/customers' : '/dashboard/customers/new', icon: UsersRound, active: pathname.startsWith('/dashboard/customers') }] : []),
    ...(has('suppliers.view', 'suppliers.create') ? [{ label: 'Suppliers', href: has('suppliers.view') ? '/dashboard/suppliers' : '/dashboard/suppliers/new', icon: UserRound, active: pathname.startsWith('/dashboard/suppliers') }] : []),
    ...(has('payments.view') ? [{ label: 'Payments & Finance', href: '/dashboard/finance', icon: CircleDollarSign, active: pathname.startsWith('/dashboard/finance') && searchParams.get('tab') !== 'periods' }] : []),
    ...(has('collections.view') ? [{ label: 'Collections', href: '/dashboard/collections', icon: HandCoins, active: pathname.startsWith('/dashboard/collections') }] : []),
    ...(has('settings.view', 'settings.edit') ? [{ label: 'Accounting periods', href: '/dashboard/finance?tab=periods', icon: CalendarDays, active: pathname.startsWith('/dashboard/finance') && searchParams.get('tab') === 'periods' }] : []),
    ...(has('expenses.view', 'expenses.create') ? [{ label: 'Expenses', href: has('expenses.view') ? '/dashboard/expenses' : '/dashboard/expenses/new', icon: Receipt, active: pathname.startsWith('/dashboard/expenses') }] : []),
    ...(has('reports.view') ? [{ label: 'Reports & Analytics', href: '/dashboard/reports', icon: FileBarChart2, active: pathname.startsWith('/dashboard/reports') }] : []),
    ...(has('insights.view') ? [{ label: 'Business Insights', href: '/dashboard/intelligence', icon: LineChart, active: pathname.startsWith('/dashboard/intelligence') }] : []),
    ...(has('audit.view') ? [{ label: 'Audit log', href: '/dashboard/audit', icon: ShieldCheck, active: pathname.startsWith('/dashboard/audit') }] : []),
    ...(has('settings.view', 'settings.edit') ? [{ label: 'Settings', href: '/dashboard/settings', icon: Settings2, active: pathname.startsWith('/dashboard/settings') && !pathname.startsWith('/dashboard/settings/users') && !pathname.startsWith('/dashboard/settings/roles') }] : []),
    ...(has('users.view', 'users.create', 'users.edit', 'users.delete', 'roles.manage') ? [{ label: 'Team access', href: has('users.view', 'users.create', 'users.edit', 'users.delete') ? '/dashboard/settings/users' : '/dashboard/settings/roles', icon: UsersRound, active: pathname.startsWith('/dashboard/settings/users') || pathname.startsWith('/dashboard/settings/roles') }] : []),
    { label: 'Ask', href: '/dashboard/uliza', icon: Bot, active: pathname.startsWith('/dashboard/uliza') },
    { label: 'My activity', href: '/dashboard/activity', icon: Activity, active: pathname.startsWith('/dashboard/activity') },
    { label: 'Password & security', href: '/dashboard/security', icon: KeyRound, active: pathname.startsWith('/dashboard/security') },
    { label: 'Help & feedback', href: '/dashboard/help-feedback', icon: LifeBuoy, active: pathname.startsWith('/dashboard/help-feedback') },
  ];
  const navGroups = [
    { label: 'Workspace', items: navItems.filter(({ label }) => label === 'Overview') },
    { label: 'Operations', items: navItems.filter(({ label }) => ['Sales', 'Products', 'Inventory', 'Purchases', 'Customers', 'Suppliers'].includes(label)) },
    { label: 'Finance', items: navItems.filter(({ label }) => ['Payments & Finance', 'Collections', 'Accounting periods', 'Expenses'].includes(label)) },
    { label: 'Insights', items: navItems.filter(({ label }) => ['Reports & Analytics', 'Business Insights'].includes(label)) },
    { label: 'Account', items: navItems.filter(({ label }) => ['Settings', 'Team access', 'Audit log', 'My activity', 'Password & security', 'Help & feedback'].includes(label)) },
  ];
  const currentNavItem = navItems.find(({ active }) => active);
  const currentNavGroup = navGroups.find(({ items }) => items.some(({ active }) => active))?.label || 'Workspace';
  const currentNavLabel = pathname.startsWith('/dashboard/notifications') ? 'Notifications' : currentNavItem?.label || 'Business overview';
  const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || user.email[0].toUpperCase();

  return (
    <div className="min-h-screen min-w-0 bg-[var(--surface-0)] lg:flex">
      <a href="#dashboard-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-[#20231f] focus:shadow-xl dark:focus:bg-[#20211f] dark:focus:text-white">Skip to main content</a>
      {mobileMenuOpen ? <button type="button" tabIndex={-1} aria-label="Close navigation" onClick={closeMobileMenu} className="fixed inset-0 z-30 bg-black/40 lg:hidden" /> : null}
      <aside ref={setMobileNavRef} aria-hidden={!isDesktop && !mobileMenuOpen} role={!isDesktop && mobileMenuOpen ? 'dialog' : undefined} aria-modal={!isDesktop && mobileMenuOpen ? true : undefined} aria-label={!isDesktop && mobileMenuOpen ? 'Main navigation' : undefined} className={`fixed inset-y-0 left-0 z-40 flex w-[270px] shrink-0 flex-col overflow-hidden border-r border-amber-200/80 bg-amber-50 px-5 py-6 text-[#20231f] shadow-2xl shadow-black/10 transition-all duration-200 dark:border-white/[0.06] dark:bg-[var(--surface-1)] dark:text-[var(--text-1)] dark:shadow-black/20 lg:sticky lg:top-0 lg:h-screen lg:self-start lg:shadow-none lg:translate-x-0 ${sidebarCollapsed ? 'lg:w-[84px] lg:px-3' : 'lg:w-[270px]'} ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className={`flex shrink-0 items-center ${compactSidebar ? 'justify-center lg:px-0' : 'justify-between px-2'}`}>
          <Link href="/dashboard" className="flex min-w-0 items-center" aria-label="Mizania dashboard" title="Mizania dashboard">
            {compactSidebar ? <><Image src="/MIZANIA_BRAND_PACKAGE/logos/svg/symbol.svg" alt="Mizania" width={64} height={64} priority className="h-10 w-10 dark:hidden" /><Image src="/MIZANIA_BRAND_PACKAGE/logos/svg/symbol-monochrome-white.svg" alt="Mizania" width={64} height={64} priority className="hidden h-10 w-10 dark:block" /></> : <><Image src="/MIZANIA_BRAND_PACKAGE/logos/svg/wordmark-dark.svg" alt="Mizania — Rekodi, fuatilia, endelea" width={780} height={160} priority className="hidden h-auto w-[180px] dark:block" /><span className="flex min-w-0 items-center gap-2 dark:hidden"><Image src="/MIZANIA_BRAND_PACKAGE/logos/svg/symbol.svg" alt="" width={52} height={52} priority className="h-9 w-9 shrink-0" /><span className="min-w-0"><span className="block truncate text-[15px] font-extrabold tracking-tight text-[#17231e]">Mizania</span><span className="mt-0.5 block truncate text-[6px] font-bold tracking-[0.14em] text-emerald-700">REKODI · FUATILIA · ENDELEA</span></span></span></>}
          </Link>
          <button ref={mobileMenuCloseRef} type="button" onClick={closeMobileMenu} aria-label="Close menu" className="rounded-lg p-2 text-[#4f584e] hover:bg-black/[0.04] dark:text-white/60 dark:hover:bg-white/10 lg:hidden"><X size={18} /></button>
        </div>
        <div className="mt-9 shrink-0">
          <button ref={locationButtonRef} type="button" aria-haspopup="dialog" aria-expanded={locationMenuOpen} onClick={toggleLocationMenu} title={compactSidebar ? `${user.businessName || 'Workspace'} · ${activeLocation?.name || 'Choose location'}` : undefined} className={`w-full rounded-xl border border-blue-100 bg-white/75 text-left shadow-sm shadow-blue-950/[0.03] transition hover:border-blue-300 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-blue-400/50 dark:hover:bg-white/[0.07] dark:focus-visible:outline-blue-400 ${compactSidebar ? 'flex justify-center p-2.5' : 'p-2.5'}`}>
            {compactSidebar ? <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-emerald-600 text-white shadow-sm shadow-emerald-900/20 dark:bg-emerald-500/20 dark:text-emerald-300">{businessBrand?.logoUrl && !workspaceLogoFailed ? <Image src={businessBrand.logoUrl} alt={`${businessBrand.name} logo`} width={36} height={36} unoptimized onError={() => setWorkspaceLogoFailed(true)} className="h-full w-full object-contain" /> : <Store size={17} />}</span> : <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-emerald-600 text-white shadow-sm shadow-emerald-900/20 dark:bg-emerald-500/20 dark:text-emerald-300">{businessBrand?.logoUrl && !workspaceLogoFailed ? <Image src={businessBrand.logoUrl} alt={`${businessBrand.name} logo`} width={40} height={40} unoptimized onError={() => setWorkspaceLogoFailed(true)} className="h-full w-full object-contain" /> : <Store size={18} strokeWidth={1.9} />}</span><div className="min-w-0 flex-1"><p className="text-[9px] font-bold uppercase tracking-[0.16em] text-blue-700 dark:text-blue-300">Workspace</p><p className="mt-0.5 truncate text-sm font-bold text-[#252b23] dark:text-white">{user.businessName || 'Your business'}</p><p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[11px] font-semibold text-[#465363] dark:text-white/75"><MapPin size={12} className="shrink-0 text-blue-700 dark:text-blue-300" />{locationsLoading ? 'Loading locations…' : activeLocation?.name || 'Choose location'}</p></div><ChevronDown size={15} className={`shrink-0 text-blue-700 transition-transform dark:text-blue-300 ${locationMenuOpen ? 'rotate-180' : ''}`} /></div>}
          </button>
          {locationMenuOpen && typeof document !== 'undefined' && createPortal(<div ref={locationMenuRef} role="dialog" aria-label="Workspace and location" style={{ left: locationMenuPosition.left, top: locationMenuPosition.top }} className="fixed z-[100] max-h-[min(360px,calc(100vh-24px))] w-[min(330px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-blue-100 bg-white p-3 text-[#252b23] shadow-2xl shadow-slate-950/25 dark:border-white/10 dark:bg-[var(--surface-1)] dark:text-[var(--text-1)]">
            <div className="border-b border-slate-100 px-2 pb-3 dark:border-white/10"><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">WORKSPACE</p><p className="mt-1 truncate text-sm font-bold">{user.businessName || 'Your business'}</p><p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#515b66] dark:text-white/70"><MapPin size={14} className="text-blue-700 dark:text-blue-300" />Active location</p><p className="mt-1 pl-[21px] text-[10px] leading-4 text-[#66717e] dark:text-white/55">Used for new activity. Dashboard and combined reports show all locations; detail reports have their own filters.</p></div>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
              {locationsLoading ? <p className="flex items-center gap-2 px-2 py-3 text-xs text-[#59616b] dark:text-white/65"><Loader2 size={14} className="animate-spin" />Loading available locations…</p> : workspaceLocations.length ? workspaceLocations.map((location) => <button key={location.id} type="button" aria-pressed={activeLocation?.id === location.id} onClick={() => { if (location.id === activeLocation?.id) { setPendingLocation(null); setLocationMenuOpen(false); } else setPendingLocation(location); }} className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${activeLocation?.id === location.id ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100' : pendingLocation?.id === location.id ? 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100 dark:ring-emerald-500' : 'hover:bg-slate-50 dark:hover:bg-white/[0.06]'}`}><MapPin size={15} className="shrink-0 text-blue-700 dark:text-blue-300" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{location.name}</span><span className="block truncate text-[10px] text-[#66717e] dark:text-white/55">{location.code} · {location.type}</span></span>{activeLocation?.id === location.id && <Check size={16} className="text-green-700 dark:text-green-400" />}</button>) : <p className="px-2 py-3 text-xs leading-5 text-[#59616b] dark:text-white/65">No active locations are available for this account.</p>}
            </div>
            {pendingLocation ? <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"><p className="text-xs leading-5 text-[#344139] dark:text-emerald-100">Switch active location to <span className="font-bold">{pendingLocation.name}</span>? New activity will use this location. Dashboard and combined reports will still show all locations; detail reports have their own filters.</p><div className="mt-2.5 flex justify-end gap-2"><button type="button" onClick={() => setPendingLocation(null)} className="min-h-9 rounded-full px-4 text-xs font-semibold text-[#58635a] transition hover:bg-black/5 dark:text-white/70 dark:hover:bg-white/10">Cancel</button><button type="button" onClick={() => { setActiveLocation(pendingLocation, user.businessId, user.id); setPendingLocation(null); setLocationMenuOpen(false); }} className="min-h-9 rounded-full bg-emerald-700 px-4 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500">Switch location</button></div></div> : null}
          </div>, document.body)}
        </div>
        <nav aria-label="Main navigation" className="dashboard-sidebar-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pb-3">
          {navGroups.filter(({ items }) => items.length > 0).map(({ label: groupLabel, items }, groupIndex) => (
            <section key={groupLabel} aria-label={`${groupLabel} navigation`}>
              {compactSidebar ? (
                groupIndex > 0 ? <div aria-hidden="true" className="mx-2 mb-2 border-t border-slate-200 dark:border-[#d8b454]/20" /> : null
              ) : (
                <button
                  type="button"
                  aria-expanded={!collapsedNavGroups[groupLabel]}
                  aria-controls={`sidebar-group-${groupLabel.toLowerCase().replace(/\s+/g, '-')}`}
                  onClick={() => setCollapsedNavGroups((groups) => ({ ...groups, [groupLabel]: !groups[groupLabel] }))}
                  className={`mb-1.5 flex min-h-8 w-full items-center justify-between rounded-lg px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700 transition hover:bg-blue-50/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:text-blue-300 dark:hover:bg-blue-950/30 dark:focus-visible:outline-blue-400 ${groupIndex === 0 ? 'mt-1' : ''}`}
                >
                  <span>{groupLabel}</span>
                  <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${collapsedNavGroups[groupLabel] ? '-rotate-90' : ''}`} />
                </button>
              )}
              <div id={`sidebar-group-${groupLabel.toLowerCase().replace(/\s+/g, '-')}`} className={`space-y-1 ${!compactSidebar && collapsedNavGroups[groupLabel] ? 'hidden' : ''}`}>
                {items.map(({ label, href, icon: Icon, active, comingSoon }) => (
                  comingSoon ? (
                    <button key={label} type="button" disabled aria-label={`${label} is not available yet`} title={`${label} is coming soon and is not available yet.`} className={`flex min-h-10 w-full cursor-not-allowed items-center rounded-xl py-2.5 text-left text-sm text-[#5f675d] dark:text-white/65 ${compactSidebar ? 'justify-center px-0' : 'gap-3 px-3'}`}>
                      <Icon size={17} strokeWidth={1.8} />{!compactSidebar ? <>{label}<span className="ml-auto rounded-md border border-slate-200 bg-white/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#62685f] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/65">Soon</span></> : null}
                    </button>
                  ) : (
                    <Link key={label} href={href} onClick={closeMobileMenu} aria-current={active ? 'page' : undefined} aria-label={compactSidebar ? label : undefined} title={compactSidebar ? label : undefined} className={`relative flex min-h-10 items-center rounded-xl py-2.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 ${compactSidebar ? 'justify-center px-0' : 'gap-3 px-3'} ${active ? "bg-blue-200 font-semibold text-blue-950 shadow-sm shadow-blue-900/[0.08] before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-full before:bg-blue-700 before:content-[''] dark:bg-[#263b69] dark:text-[#e1ebff] dark:shadow-white/[0.05] dark:before:bg-[#7da9ff]" : 'text-[#3f4940] hover:bg-black/[0.03] hover:text-[#20231f] dark:text-white/75 dark:hover:bg-white/[0.07] dark:hover:text-white'}`}>
                      <Icon size={17} strokeWidth={1.8} />{!compactSidebar ? label : null}
                    </Link>
                  )
                ))}
              </div>
            </section>
          ))}
        </nav>
      </aside>

      <div className="mx-auto min-w-0 w-full max-w-[1500px] flex-1">
        <header className="sticky top-3 z-20 mx-2 mt-2 flex h-[60px] min-w-0 items-center justify-between gap-1.5 rounded-xl border border-white/70 bg-white/75 px-2.5 shadow-[0_8px_28px_rgba(24,31,44,0.12)] backdrop-blur-xl min-[390px]:mx-3 min-[390px]:mt-3 min-[390px]:h-[64px] min-[390px]:px-3 sm:mx-7 sm:gap-2 sm:px-5 lg:mx-10 dark:border-white/10 dark:bg-[#1c1f24]/70 dark:shadow-[0_8px_28px_rgba(0,0,0,0.28)]">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button ref={mobileMenuTriggerRef} type="button" onClick={() => isDesktop ? toggleSidebar() : setMobileMenuOpen(true)} aria-label={isDesktop ? sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar' : 'Open navigation'} title={isDesktop ? sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar' : 'Open navigation'} aria-haspopup={!isDesktop ? 'dialog' : undefined} aria-expanded={!isDesktop ? mobileMenuOpen : undefined} className="inline-flex h-10 w-10 shrink-0 items-center justify-center bg-transparent text-[#4f544c] transition hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600] dark:bg-transparent dark:text-white/80 dark:hover:bg-transparent"><Menu size={19} /></button>
            <div className="min-w-0"><p className="truncate text-xs font-medium text-[#687368] dark:text-white/55">{pathname.startsWith('/dashboard/notifications') ? 'Workspace' : currentNavGroup}</p><p className="mt-0.5 truncate text-sm font-semibold text-[#20231f] dark:text-white">{currentNavLabel}</p></div>
          </div>
          <div className="flex shrink-0 items-center gap-1 min-[390px]:gap-1.5 sm:gap-5">
            <ThemeToggle />
            <NotificationBadge />
            <div className="hidden h-8 w-px bg-[#e8e9e5] sm:block" />
            <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAccountMenuOpen(false); }}>
              <button ref={avatarButton} type="button" aria-label="Open account menu" aria-haspopup="menu" aria-expanded={accountMenuOpen} onClick={() => setAccountMenuOpen((open) => !open)} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-[#f4f6ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]">
                {avatarUrl ? <Image src={avatarUrl} alt="Profile" width={36} height={36} unoptimized className="h-9 w-9 shrink-0 rounded-full object-cover" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#fff0e3] text-xs font-bold text-[#693100] dark:bg-[var(--accent-soft)] dark:text-[var(--accent-strong)]">{initials}</span>}
                <span className="hidden min-w-0 sm:block"><span className="block max-w-40 truncate text-xs font-semibold text-[#30342e]">{user.name || `${user.firstName} ${user.lastName}`}</span><span className="mt-0.5 block max-w-40 truncate text-[10px] text-[#73766f]">{user.roles?.[0] || 'Team member'}</span></span>
                <ChevronDown size={14} className={`hidden text-[#c24e00] transition sm:block dark:text-[var(--accent-strong)] ${accountMenuOpen ? 'rotate-180' : ''}`} />
              </button>
              <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose profile photo" onChange={(event) => void handleAvatarChange(event.target.files?.[0])} />
              {accountMenuOpen ? <div role="menu" aria-label="Account options" className="absolute right-0 top-full z-30 mt-2 w-56 rounded-xl border border-[#e2e7d3] bg-white p-1.5 shadow-xl shadow-black/10 dark:border-[var(--border-1)] dark:bg-[var(--surface-1)]">
                {avatarUrl ? <button type="button" role="menuitem" onClick={() => { setAccountMenuOpen(false); setAvatarPreviewOpen(true); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#30342e] transition hover:bg-[#fff2e6] hover:text-[#693100]"><Eye size={16} className="text-[#c24e00]" />View profile photo</button> : null}
                <button type="button" role="menuitem" disabled={avatarBusy} onClick={() => photoInput.current?.click()} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#30342e] transition hover:bg-[#fff2e6] hover:text-[#693100] disabled:opacity-60">{avatarBusy ? <Loader2 size={16} className="animate-spin text-[#c24e00]" /> : <ImagePlus size={16} className="text-[#c24e00]" />}{avatarBusy ? 'Saving photo…' : avatarUrl ? 'Change profile photo' : 'Add profile photo'}</button>
                {avatarUrl ? <button type="button" role="menuitem" disabled={avatarBusy} onClick={() => void handleRemoveAvatar()} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#a63832] transition hover:bg-[#fff0ed] disabled:opacity-60"><Trash2 size={16} />Remove profile photo</button> : null}
                <Link href="/dashboard/security" role="menuitem" onClick={() => setAccountMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#30342e] transition hover:bg-[#fff2e6] hover:text-[#693100]"><Settings2 size={16} className="text-[#c24e00]" />Change password</Link>
              </div> : null}
            </div>
            <button type="button" onClick={() => { setAccountMenuOpen(false); setLogoutConfirmOpen(true); }} disabled={isSigningOut} aria-label={isSigningOut ? 'Signing out' : 'Sign out'} className="flex items-center gap-2 rounded-full border border-[#e8e9e5] bg-[#fcfcfb] px-2.5 py-2 text-xs font-semibold text-[#545850] transition hover:border-[#cbd0c6] hover:bg-[#f8f9f6] disabled:opacity-60 sm:px-3 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/80 dark:hover:border-white/20 dark:hover:bg-white/[0.08]"><LogOut size={15} /><span className="hidden md:inline">{isSigningOut ? 'Signing out' : 'Sign out'}</span></button>
          </div>
        </header>
        <main id="dashboard-main" tabIndex={-1} className="w-full min-w-0 p-2 min-[390px]:p-3 sm:p-5 lg:p-10">{children}</main>
      </div>
      {avatarCropSource && typeof document !== 'undefined' ? createPortal(<div role="dialog" aria-modal="true" aria-labelledby="avatar-crop-title" aria-describedby="avatar-crop-description" className="ui-modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4" onClick={(event) => {
        if (event.target === event.currentTarget && !avatarBusy) {
          URL.revokeObjectURL(avatarCropSource.url);
          setAvatarCropSource(null);
          if (photoInput.current) photoInput.current.value = '';
        }
      }}>
        <section className="w-full max-w-md overflow-hidden rounded-[30px] border border-white/10 bg-[#111612] p-5 text-white shadow-[0_30px_90px_rgba(0,0,0,0.55)] sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e6ce72]">Photo is over 5 MB</p><h2 id="avatar-crop-title" className="mt-1 text-lg font-semibold">Crop your profile photo</h2><p id="avatar-crop-description" className="mt-1 max-w-sm text-sm leading-5 text-white/65">Drag the photo to choose what appears in the round profile picture. Zoom in or out, then save.</p></div>
            <button type="button" disabled={avatarBusy} aria-label="Cancel photo crop" onClick={() => {
              URL.revokeObjectURL(avatarCropSource.url);
              setAvatarCropSource(null);
              if (photoInput.current) photoInput.current.value = '';
            }} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 text-white/80 transition hover:bg-white/10 disabled:opacity-50"><X size={18} /></button>
          </div>
          <div ref={avatarCropViewport} className="relative mx-auto mt-5 size-[min(76vw,320px)] touch-none select-none overflow-hidden rounded-full border-4 border-white/10 bg-black shadow-[0_0_0_3px_rgba(250,126,30,0.8),0_0_34px_rgba(214,41,118,0.2)]" onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            avatarCropDrag.current = { x: event.clientX, y: event.clientY, offsetX: avatarCropOffset.x, offsetY: avatarCropOffset.y };
          }} onPointerMove={(event) => {
            const drag = avatarCropDrag.current;
            if (!drag || !avatarCropSource) return;
            const size = event.currentTarget.clientWidth;
            const coverScale = Math.max(size / avatarCropSource.width, size / avatarCropSource.height) * avatarCropZoom;
            const boundX = Math.max(0, (avatarCropSource.width * coverScale - size) / 2);
            const boundY = Math.max(0, (avatarCropSource.height * coverScale - size) / 2);
            setAvatarCropOffset({ x: Math.max(-boundX, Math.min(boundX, drag.offsetX + event.clientX - drag.x)), y: Math.max(-boundY, Math.min(boundY, drag.offsetY + event.clientY - drag.y)) });
          }} onPointerUp={() => { avatarCropDrag.current = null; }} onPointerCancel={() => { avatarCropDrag.current = null; }}>
            {(() => {
              const size = 320;
              const scale = Math.max(size / avatarCropSource.width, size / avatarCropSource.height) * avatarCropZoom;
              return <Image src={avatarCropSource.url} alt="Moveable crop preview" width={Math.ceil(avatarCropSource.width * scale)} height={Math.ceil(avatarCropSource.height * scale)} unoptimized draggable={false} className="pointer-events-none absolute left-1/2 top-1/2 max-w-none" style={{ width: avatarCropSource.width * scale, height: avatarCropSource.height * scale, transform: `translate(calc(-50% + ${avatarCropOffset.x}px), calc(-50% + ${avatarCropOffset.y}px))` }} />;
            })()}
          </div>
          <label className="mt-5 block text-xs font-semibold text-white/75" htmlFor="avatar-crop-zoom">Zoom</label>
          <input id="avatar-crop-zoom" type="range" min="1" max="3" step="0.01" value={avatarCropZoom} onChange={(event) => {
            const nextZoom = Number(event.target.value);
            setAvatarCropZoom(nextZoom);
            if (avatarCropSource && avatarCropViewport.current) {
              const size = avatarCropViewport.current.clientWidth;
              const coverScale = Math.max(size / avatarCropSource.width, size / avatarCropSource.height) * nextZoom;
              const boundX = Math.max(0, (avatarCropSource.width * coverScale - size) / 2);
              const boundY = Math.max(0, (avatarCropSource.height * coverScale - size) / 2);
              setAvatarCropOffset((current) => ({ x: Math.max(-boundX, Math.min(boundX, current.x)), y: Math.max(-boundY, Math.min(boundY, current.y)) }));
            }
          }} className="mt-2 w-full accent-[#f28b27]" />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" disabled={avatarBusy} onClick={() => {
              URL.revokeObjectURL(avatarCropSource.url);
              setAvatarCropSource(null);
              if (photoInput.current) photoInput.current.value = '';
            }} className="min-h-10 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white/80 transition hover:bg-white/10 disabled:opacity-50">Cancel</button>
            <button type="button" disabled={avatarBusy} onClick={() => void confirmAvatarCrop()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#f5c94e] via-[#fa7e1e] to-[#d62976] px-4 text-sm font-bold text-[#1a1711] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60">{avatarBusy ? <Loader2 size={16} className="animate-spin" /> : null}{avatarBusy ? 'Saving crop…' : 'Save cropped photo'}</button>
          </div>
          <p className="mt-3 text-center text-[11px] text-white/45">Images larger than 5 MB open here. Maximum file size is 10 MB.</p>
        </section>
      </div>, document.body) : null}
      {avatarPreviewOpen && avatarUrl && typeof document !== 'undefined' ? createPortal(<div role="dialog" aria-modal="true" aria-labelledby="avatar-preview-title" aria-describedby="avatar-preview-description" className="avatar-viewer-backdrop ui-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6" onClick={(event) => { if (event.target === event.currentTarget) setAvatarPreviewOpen(false); }}>
        <div className="avatar-viewer-panel relative flex h-[min(82dvh,720px)] max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-[32px] border border-white/10 bg-[#101411] text-white shadow-[0_32px_100px_rgba(0,0,0,0.55)] sm:h-[min(78dvh,720px)] sm:rounded-[40px]">
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <Image src={avatarUrl} alt="" fill unoptimized sizes="100vw" className="scale-110 object-cover opacity-20 blur-3xl" />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,13,10,0.76),rgba(9,13,10,0.52)_38%,rgba(9,13,10,0.88))]" />
          </div>
          <div className="relative z-10 flex shrink-0 items-center justify-between gap-3 px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="avatar-story-ring grid h-12 w-12 shrink-0 place-items-center rounded-full p-[2px]">
                <span className="h-full w-full overflow-hidden rounded-full border-2 border-[#101411] bg-[#263126]">
                  <Image src={avatarUrl} alt="" width={48} height={48} unoptimized className="h-full w-full object-cover" />
                </span>
              </span>
              <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e6ce72]">Profile photo</p><h2 id="avatar-preview-title" className="mt-0.5 truncate text-base font-semibold sm:text-lg">{user.name || `${user.firstName} ${user.lastName}`}</h2><p id="avatar-preview-description" className="mt-0.5 text-xs text-white/65">Account profile image · Full view</p></div>
            </div>
            <button ref={avatarPreviewCloseButton} type="button" aria-label="Close profile photo preview" onClick={() => setAvatarPreviewOpen(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-black/25 text-white/90 backdrop-blur-md transition hover:border-white/30 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2cd58]"><X size={18} /></button>
          </div>
          <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-3 pb-3 sm:px-6 sm:pb-5">
            <div className={`avatar-photo-frame relative shrink-0 p-[3px] shadow-[0_18px_55px_rgba(0,0,0,0.42)] ${avatarPreviewSize.isCircle ? 'rounded-full' : 'rounded-[34px]'}`} style={{ width: avatarPreviewSize.width, height: avatarPreviewSize.height }}>
              <div className={`h-full w-full overflow-hidden border-[3px] border-[#111611] bg-[#111611] ${avatarPreviewSize.isCircle ? 'rounded-full' : 'rounded-[31px]'}`}>
                <Image src={avatarUrl} alt={`Profile photo of ${user.name || `${user.firstName} ${user.lastName}`}`} width={1600} height={1600} unoptimized sizes="(max-width: 640px) 82vw, 520px" onLoad={(event) => {
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (!naturalWidth || !naturalHeight) return;
                  const maxSide = Math.min(520, window.innerWidth * 0.82, window.innerHeight * 0.58);
                  const scale = maxSide / Math.max(naturalWidth, naturalHeight);
                  const ratio = naturalWidth / naturalHeight;
                  setAvatarPreviewSize({ width: Math.max(1, Math.round(naturalWidth * scale)), height: Math.max(1, Math.round(naturalHeight * scale)), isCircle: ratio >= 0.92 && ratio <= 1.08 });
                }} className="h-full w-full object-cover" />
              </div>
            </div>
          </div>
          <div className="relative z-10 flex shrink-0 items-center justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 sm:pb-5">
            <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-[11px] font-medium tracking-wide text-white/65 backdrop-blur">Mizania · Profile photo</span>
          </div>
        </div>
      </div>, document.body) : null}
      {logoutConfirmOpen && typeof document !== 'undefined' ? createPortal(<div role="presentation" className="fixed inset-0 ui-modal-backdrop z-[80] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setLogoutConfirmOpen(false); }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="logout-confirm-title" aria-describedby="logout-confirm-description" className="w-full max-w-sm rounded-2xl border border-[#e5e7e0] bg-white p-5 text-[#20211f] shadow-2xl dark:border-[var(--border-2)] dark:bg-[var(--surface-1)] dark:text-[var(--text-1)]">
          <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e7f4ed] text-[#16734a] dark:bg-[#173426] dark:text-[#77ddb0]"><LogOut size={19} /></span><div><h2 id="logout-confirm-title" className="text-base font-semibold">Sign out?</h2><p id="logout-confirm-description" className="mt-1 text-sm leading-5 text-[#62685d] dark:text-[var(--text-3)]">Are you sure you want to sign out of your account?</p></div></div>
          <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setLogoutConfirmOpen(false)} className="min-h-10 rounded-xl border border-[#dfe2da] px-4 text-sm font-semibold text-[#454a42] transition hover:bg-[#f5f6f2] dark:border-[var(--border-2)] dark:text-[var(--text-1)] dark:hover:bg-[var(--surface-2)]">Cancel</button><button type="button" onClick={() => void handleLogout()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#a63832] px-4 text-sm font-semibold text-white transition hover:bg-[#8f2d28] disabled:opacity-60 dark:bg-[#8f302b] dark:hover:bg-[#a63832]"><LogOut size={15} />{isSigningOut ? 'Signing out…' : 'Yes, sign out'}</button></div>
        </section>
      </div>, document.body) : null}
      <RouteTransitionOverlay />
      <SessionTimeoutGuard />
      <FloatingUliza />
    </div>
  );
}
