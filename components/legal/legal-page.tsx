import Link from 'next/link';
import { LEGAL, contactEmail } from '@/lib/legal';

/** A legal page in the marketing layout: title, effective date, then readable sections. */
export function LegalPage({ title, intro, children }: { title: string; intro: React.ReactNode; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-[760px] px-5 pb-24 pt-12 sm:pt-20">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Effective {LEGAL.effective}</p>
      <h1 className="mt-3 font-display text-display-md font-extrabold text-balance">{title}</h1>
      <div className="mt-5 text-[17px] leading-relaxed text-muted">{intro}</div>
      <nav aria-label="Legal pages" className="mt-6 flex flex-wrap gap-2 text-sm">
        {[
          ['Privacy Policy', '/privacy'],
          ['Terms of Service', '/terms'],
          ['Refund Policy', '/refunds'],
        ].map(([label, href]) => (
          <Link key={href} href={href} className="rounded-full bg-ink/[0.05] px-3 py-1 font-semibold text-ink hover:bg-ink/10">
            {label}
          </Link>
        ))}
      </nav>
      <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-ink/85 [&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2 [&_li]:mt-1.5 [&_p+p]:mt-3 [&_ul+p]:mt-3 [&_strong]:text-ink [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 font-display text-xl font-bold tracking-[-0.01em] text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** A detail that must be filled in lib/legal.ts: shown highlighted until it is. */
function Blank({ value, label }: { value: string; label: string }) {
  return value ? <>{value}</> : <mark className="rounded bg-lemon px-1 font-semibold text-ink">[{label}]</mark>;
}

export const Operator = () => <Blank value={LEGAL.legalName} label="legal name" />;
export const Country = () => <Blank value={LEGAL.country} label="country" />;

/** The contact address as a link, or the footer's Contact link when none is set. */
export function Contact() {
  const email = contactEmail();
  return email ? <a href={`mailto:${email}`}>{email}</a> : <>us through the Contact link at the bottom of this page</>;
}
