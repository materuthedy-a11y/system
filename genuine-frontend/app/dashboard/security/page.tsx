import { redirect } from 'next/navigation';

/** Password & security now lives under My account. */
export default function SecurityRedirect() {
  redirect('/dashboard/account/security');
}
