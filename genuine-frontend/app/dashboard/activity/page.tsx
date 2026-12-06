import { redirect } from 'next/navigation';

/** My activity now lives under My account. */
export default function ActivityRedirect() {
  redirect('/dashboard/account/activity');
}
