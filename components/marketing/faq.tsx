const ITEMS = [
  {
    q: 'Where does SignalReach look?',
    a: 'Reddit, X (Twitter), Hacker News and Bluesky on every plan, plus LinkedIn posts (beta) on Pro and Agency. Scans run automatically on a schedule, and you can trigger one any time.',
  },
  {
    q: 'Does it post for me?',
    a: 'No. SignalReach finds the conversation and drafts a reply; you read it, edit it and post it yourself from your own account. Auto-posting is how accounts get banned, and replies people can tell are automated don\'t convert.',
  },
  {
    q: 'How is "intent" scored?',
    a: 'Every matched post is read by an AI model against your offer profile. It gets a 0–100 score, an intent label (ready to buy, asking for recommendations, hiring, unhappy with a competitor…) and a one-line reason so you can trust or override it.',
  },
  {
    q: 'I\'m an agency. Can I run this for clients?',
    a: 'Yes. Each client gets its own workspace with its own offer profile, keywords and inbox. The Agency plan includes 25 workspaces and 10 team seats.',
  },
  {
    q: 'Can I cancel any time?',
    a: 'Yes. Cancel from Billing and you keep your plan until the end of the period you paid for, then drop back to Free. Your data stays.',
  },
];

export function Faq() {
  return (
    <div id="faq" className="scroll-mt-20">
      <h2 className="text-center text-2xl font-semibold tracking-tight">Questions</h2>
      <div className="mt-8 divide-y divide-line rounded-2xl border border-line bg-panel">
        {ITEMS.map((item) => (
          <details key={item.q} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14px] font-medium">
              {item.q}
              <span className="text-faint transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{item.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
