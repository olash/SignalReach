import { env } from '@/lib/env';
import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { truncate } from '@/lib/utils';

export interface AlertSignal {
  id: string;
  platform: Platform;
  title: string | null;
  content: string;
  url: string | null;
  score: number | null;
  score_reason: string | null;
  author_handle: string | null;
}

/** Alert webhooks go to Slack or Discord only (the database enforces the same rule). */
export const WEBHOOK_URL = /^https:\/\/(hooks\.slack\.com|(discord|discordapp)\.com\/api\/webhooks)\//;

// Post text is untrusted: in Slack, "<!channel>" or "<https://evil|your bank>" is markup, so the
// three control characters are escaped; in Discord, masked links are escaped and mentions are off.
const slackSafe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const discordSafe = (s: string) => s.replace(/([[\]()`])/g, '\\$1');

/** Build a chat message. Works for Slack incoming webhooks and Discord webhooks. */
export function buildChatAlert(workspaceName: string, signals: AlertSignal[], appUrl: string) {
  const build = (safe: (s: string) => string, bold: string) => {
    const lines = signals.slice(0, 10).map((s) => {
      const label = PLATFORM_META[s.platform].short;
      const head = safe(truncate((s.title ?? s.content).replace(/\s+/g, ' '), 140));
      const handle = s.author_handle ? ` · ${safe(s.author_handle)}` : '';
      const reason = s.score_reason ? `\n   _${safe(s.score_reason)}_` : '';
      const url = s.url && /^https:\/\//.test(s.url) ? `\n   ${s.url}` : '';
      return `• ${bold}${s.score ?? '–'}${bold} · ${label}${handle}\n   ${head}${reason}${url}`;
    });
    const header = `🔔 ${signals.length} new high-intent signal${signals.length === 1 ? '' : 's'} for ${bold}${safe(workspaceName)}${bold}`;
    return `${header}\n\n${lines.join('\n\n')}\n\nOpen your inbox: ${appUrl}`;
  };
  return {
    slack: { text: build(slackSafe, '*') },
    discord: { content: build(discordSafe, '**').slice(0, 1990), allowed_mentions: { parse: [] as string[] } },
  };
}

export async function sendWebhookAlert(webhookUrl: string, workspaceName: string, signals: AlertSignal[], appUrl: string) {
  if (!WEBHOOK_URL.test(webhookUrl)) throw new Error('Alerts go to Slack or Discord webhooks only');
  const msg = buildChatAlert(workspaceName, signals, appUrl);
  const isDiscord = /discord(app)?\.com\/api\/webhooks/.test(webhookUrl);
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(isDiscord ? msg.discord : msg.slack),
    // A webhook never needs a redirect; following one could send the alert somewhere else.
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function buildDigestEmail(workspaceName: string, signals: AlertSignal[], appUrl: string) {
  const rows = signals
    .slice(0, 15)
    .map(
      (s) => `<tr><td style="padding:12px 0;border-bottom:1px solid #eee">
        <div style="font:600 12px system-ui;color:#6b7280">${PLATFORM_META[s.platform].label} · score ${s.score ?? '–'}</div>
        <div style="font:14px/1.5 system-ui;color:#111827;margin-top:4px">${escapeHtml(truncate((s.title ?? s.content).replace(/\s+/g, ' '), 220))}</div>
        ${s.score_reason ? `<div style="font:13px system-ui;color:#6b7280;margin-top:4px">${escapeHtml(s.score_reason)}</div>` : ''}
      </td></tr>`,
    )
    .join('');
  const subject = `${signals.length} new lead${signals.length === 1 ? '' : 's'} for ${workspaceName}`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px">
    <h1 style="font:600 18px system-ui;color:#111827">${escapeHtml(subject)}</h1>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p><a href="${appUrl}" style="display:inline-block;margin-top:16px;padding:10px 16px;background:#111827;color:#fff;border-radius:8px;text-decoration:none;font:600 14px system-ui">Open inbox</a></p>
  </div>`;
  return { subject, html };
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const key = env.resendApiKey();
  if (!key) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.emailFrom(), to, subject, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Email provider responded ${res.status}`);
  return true;
}
