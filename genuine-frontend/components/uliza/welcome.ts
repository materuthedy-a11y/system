const SUBTITLES = [
  'Ask how to do anything in Mizania — I guide you step by step from the user guide, and answer from your real business data.',
  'Stuck on a screen or an error? Ask me what to do. I can also check sales, stock, debts and cash flow.',
  'New here? Ask "Where do I start?". Any language works — Kiswahili, English, or yours.',
  'From "How do I sell on credit?" to "How much do I owe suppliers?" — ask me.',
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
