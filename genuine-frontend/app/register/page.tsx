'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AuthField, AuthFrame, FormError, reportAuthError, SubmitButton } from '@/components/auth/AuthFrame';
import { FormField } from '@/components/ui/forms/field';
import { Select } from '@/components/ui/forms/select';
import { AuthLoadingOverlay } from '@/components/auth/AuthLoadingOverlay';
import { PasswordToggle } from '@/components/ui/forms/password-input';
import { useAuthStore } from '@/store/authStore';
import { passwordRules, PASSWORD_POLICY_MESSAGE } from '@/lib/passwordPolicy';


export default function RegisterPage() {
  const router = useRouter();
  const register = useAuthStore((state) => state.register);
  const authStatus = useAuthStore((state) => state.status);
  const initialize = useAuthStore((state) => state.initialize);
  const initializationStarted = useRef(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const matchedRules = useMemo(() => passwordRules.map((rule) => rule.test(password)), [password]);

  // Already signed in: there is no reason to create a second workspace from this browser.
  useEffect(() => {
    if (!initializationStarted.current) {
      initializationStarted.current = true;
      if (useAuthStore.getState().status === 'loading') void initialize();
    }
  }, [initialize]);

  useEffect(() => {
    if (authStatus === 'authenticated' && !isSubmitting && !isRedirecting) router.replace('/dashboard');
  }, [authStatus, isSubmitting, isRedirecting, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || isRedirecting) return;
    setError('');
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      reportAuthError('Enter a first and last name with at least 2 characters each.', setError);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      reportAuthError('Enter a valid email address.', setError);
      return;
    }
    if (!businessName.trim()) {
      reportAuthError('Enter your business name.', setError);
      return;
    }
    if (!businessType) {
      reportAuthError('Select your business type.', setError);
      return;
    }
    if (!matchedRules.every(Boolean)) {
      reportAuthError(PASSWORD_POLICY_MESSAGE, setError);
      return;
    }
    if (password !== confirmPassword) {
      reportAuthError('The passwords do not match.', setError);
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim().toLowerCase(),
        businessName: businessName.trim(),
        businessType,
        password,
      });
      setIsRedirecting(true);
      router.replace('/dashboard');
    } catch (cause) {
      setIsRedirecting(false);
      reportAuthError(cause instanceof Error ? cause.message : 'We could not create your account. Please try again.', setError);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
    <AuthFrame eyebrow="Start your workspace" title="Create your business account" description="Set up secure access for your team and bring your operations together.">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FormError message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <AuthField label="First name" id="firstName" autoComplete="given-name" placeholder="First name" value={firstName} onChange={setFirstName} disabled={isSubmitting} />
          <AuthField label="Last name" id="lastName" autoComplete="family-name" placeholder="Last name" value={lastName} onChange={setLastName} disabled={isSubmitting} />
        </div>
        <AuthField label="Work email" id="email" type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={setEmail} disabled={isSubmitting} />
        <AuthField label="Business name" id="businessName" autoComplete="organization" placeholder="Your business" value={businessName} onChange={setBusinessName} disabled={isSubmitting} />
        <FormField label="Business type" htmlFor="businessType" className="gap-2" labelClassName="text-white">
          {(control) => (
            <Select
              {...control}
              id="businessType"
              name="businessType"
              value={businessType}
              onChange={(event) => setBusinessType(event.target.value)}
              disabled={isSubmitting}
              variant="auth"
              className="h-12 bg-black/30 shadow-inner shadow-black/25"
            >
              <option value="">Select business type</option>
              <option value="Distribution">Distribution</option>
              <option value="Retail">Retail</option>
              <option value="Wholesale">Wholesale</option>
              <option value="Other">Other</option>
            </Select>
          )}
        </FormField>
        <AuthField label="Password" id="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="Create a strong password" value={password} onChange={setPassword} disabled={isSubmitting} maxLength={128} suffix={<PasswordToggle show={showPassword} disabled={isSubmitting} onToggle={() => setShowPassword((shown) => !shown)} />} />
        <div className="grid gap-1.5 rounded-xl border border-white/15 bg-black/20 px-3.5 py-3 text-xs backdrop-blur-sm sm:grid-cols-2">
          {passwordRules.map((rule, index) => <p key={rule.label} className={matchedRules[index] ? 'font-medium text-emerald-400' : 'font-medium text-red-400'}><span className="mr-1.5">{matchedRules[index] ? '✓' : '○'}</span>{rule.label}</p>)}
        </div>
        <AuthField label="Confirm password" id="confirmPassword" type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="Type your password again" value={confirmPassword} onChange={setConfirmPassword} disabled={isSubmitting} maxLength={128} suffix={<PasswordToggle show={showPassword} disabled={isSubmitting} onToggle={() => setShowPassword((shown) => !shown)} />} />
        <p className="text-xs leading-5 text-white/70">By creating an account, you confirm that you are authorized to set up this business workspace.</p>
        <SubmitButton loading={isSubmitting || isRedirecting}>Create account <span aria-hidden="true">→</span></SubmitButton>
        <p className="text-center text-sm text-white/75">Already have an account? <Link href="/login" className="font-semibold text-white underline-offset-4 hover:underline">Sign in</Link></p>
      </form>
    </AuthFrame>
    {isSubmitting || isRedirecting ? <AuthLoadingOverlay message={isRedirecting ? 'Opening your workspace…' : 'Creating your workspace…'} /> : null}
    </>
  );
}
