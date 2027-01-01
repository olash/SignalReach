import { automaticScans } from '@/lib/plans';

const ITEMS = [
  {
    q: 'Where does SignalReach look?',
    a: 'Reddit, X (Twitter, beta), LinkedIn (beta), Hacker News, Bluesky and YouTube comments (beta), on every plan. Pro and Agency add hiring signals (companies on LinkedIn Jobs hiring for the work you do, contract roles first) and company news (funding rounds and launches at the kind of company that buys from you), both in beta. Each plan includes a monthly number of searches on the paid sources; Hacker News and Bluesky are unlimited. Before anything reaches the AI, SignalReach drops sellers, job ads, articles and posts that aren\'t asking for anything. ' + (automaticScans() ? 'On Free, scans run automatically every 3 days. On Pro and Agency, switch on daily automatic scans in Settings. On any plan you can run a scan whenever you like from the Listening page.' : 'You run a scan whenever you like from the Listening page.'),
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

/** Public support address, set per deployment. Hidden when not configured. */
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

export function Faq() {
  return (
    <div id="faq" className="grid scroll-mt-24 gap-8 lg:grid-cols-[0.8fr_1.2fr]">
      <div>
        <h2 className="font-display text-display-md font-extrabold text-balance">Questions, answered</h2>
        {CONTACT ? (
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-muted">
            Something else on your mind? Write to{' '}
            <a href={`mailto:${CONTACT}`} className="font-semibold text-ink underline decoration-lemon decoration-[3px] underline-offset-4">
              {CONTACT}
            </a>
            .
          </p>
        ) : (
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-muted">The short version: it finds the posts, you write the replies.</p>
        )}
      </div>
      <div className="space-y-2">
        {ITEMS.map((item) => (
          <details
            key={item.q}
            className="group rounded-2xl bg-panel px-5 py-4 shadow-card ring-1 ring-ink/[0.05] open:ring-ink/15 [&_summary::-webkit-details-marker]:hidden"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-bold">
              {item.q}
              <span
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg leading-none transition-transform group-open:rotate-45 group-open:bg-lemon"
              >
                +
              </span>
            </summary>
            <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-muted">{item.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
