const SUBTITLES = [
  'Ask me anything about your sales, stock, expenses, customers or cash flow — I answer from your real business data.',
  'I can look up your sales, stock levels, expenses and outstanding invoices. What would you like to know?',
  'Your numbers, explained simply. Try sales this month, low stock, or how cash flow is looking.',
  'Need a quick answer? I can check sales, inventory, expenses and customer balances.',
];

export function timeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function pickSubtitle(): string {
  return SUBTITLES[Math.floor(Math.random() * SUBTITLES.length)];
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
