import { notFound } from 'next/navigation';
import { AccountPage, type AccountTab } from '@/components/account/AccountPage';

const sections: AccountTab[] = ['security', 'notifications', 'activity'];

export default function AccountSectionRoute({ params }: { params: { tab: string } }) {
  const tab = params.tab as AccountTab;
  if (!sections.includes(tab)) notFound();
  return <AccountPage tab={tab} />;
}
