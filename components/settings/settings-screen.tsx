'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Lock, PaperPlaneTilt, Trash, UserPlus, X } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { TagInput } from '@/components/tag-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Avatar, Segmented } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { deleteWorkspace, inviteMember, removeMember, revokeInvite, sendTestAlert, updateWorkspace } from '@/lib/actions/workspace';
import { TONES, TONE_LABELS, type Tone } from '@/lib/ai/constants';
import type { Workspace } from '@/lib/auth';

type Persona = 'freelancer' | 'agency' | 'saas';

export function SettingsScreen({
  workspace: ws,
  userId,
  isAdmin,
  isOwner,
  limits,
  members,
  invites,
}: {
  workspace: Workspace;
  userId: string;
  isAdmin: boolean;
  isOwner: boolean;
  limits: { alerts: boolean; seats: number; planName: string; scans: { mode: 'always' | 'toggle'; interval: string; paused: boolean } };
  members: { userId: string; role: string; name: string | null; email: string; avatar: string | null }[];
  invites: { id: string; email: string; created_at: string }[];
}) {
  const router = useRouter();
  const [profile, setProfile] = useState({
    name: ws.name,
    persona: ws.persona as Persona,
    website_url: ws.website_url ?? '',
    product_name: ws.product_name ?? '',
    offer_summary: ws.offer_summary ?? '',
    ideal_customer: ws.ideal_customer ?? '',
    service_area: ws.service_area ?? '',
    not_offered: ws.not_offered ?? '',
    pain_points: ws.pain_points,
    competitors: ws.competitors,
  });
  const [tone, setTone] = useState<Tone>(ws.reply_tone as Tone);
  const [signature, setSignature] = useState(ws.reply_signature ?? '');
  const [webhook, setWebhook] = useState(ws.slack_webhook_url ?? '');
  const [alertMin, setAlertMin] = useState(ws.alert_min_score);
  const [digest, setDigest] = useState(ws.email_digest);
  const [autoScan, setAutoScan] = useState(ws.auto_scan);
  const [inviteEmail, setInviteEmail] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  async function save(section: string, patch: Parameters<typeof updateWorkspace>[1]) {
    setBusy(section);
    const res = await updateWorkspace(ws.id, patch);
    setBusy(null);
    if (!res.ok) toast.error(res.error);
    else toast.success('Saved');
  }

  const seatsUsed = members.length + invites.length;

  return (
    <div>
      <PageHeader title="Settings" description={`${ws.name} workspace`} />
      <div className="grid gap-8 px-4 pb-10 sm:px-8 lg:grid-cols-[176px_minmax(0,760px)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-8 space-y-0.5 text-sm font-semibold">
            {[
              ['offer', 'Offer profile'],
              ['reply', 'Reply style'],
              ['scans', 'Automatic scans'],
              ['notifications', 'Notifications'],
              ['team', 'Team'],
              ...(isOwner ? [['danger', 'Delete workspace']] : []),
            ].map(([id, label]) => (
              <li key={id}>
                <a href={`#section-${id}`} className="block rounded-full px-3.5 py-2 text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-4">
          {!isAdmin && <p className="rounded-2xl bg-lemon-soft px-4 py-3 text-[13px] font-medium text-ink">Only workspace admins can change these settings.</p>}

          <Card id="section-offer" className="scroll-mt-6">
            <CardHeader title="Offer profile" description="The AI uses this to score posts and write replies. Be specific." />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Workspace name" htmlFor="name">
                  <Input id="name" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} disabled={!isAdmin} maxLength={80} />
                </Field>
                <Field label="You are a…" htmlFor="persona">
                  <select
                    id="persona"
                    value={profile.persona}
                    onChange={(e) => setProfile({ ...profile, persona: e.target.value as Persona })}
                    disabled={!isAdmin}
                    className="h-11 w-full rounded-xl border border-ink/[0.12] bg-panel px-3.5 text-sm hover:border-ink/25 focus:border-ink focus:outline-none focus:ring-4 focus:ring-lemon/70"
                  >
                    <option value="freelancer">Freelancer or consultant</option>
                    <option value="agency">Agency</option>
                    <option value="saas">SaaS or product</option>
                  </select>
                </Field>
                <Field label="Website" htmlFor="website">
                  <Input id="website" value={profile.website_url} onChange={(e) => setProfile({ ...profile, website_url: e.target.value })} disabled={!isAdmin} placeholder="https://" />
                </Field>
                <Field label="Product or brand name" htmlFor="product">
                  <Input id="product" value={profile.product_name} onChange={(e) => setProfile({ ...profile, product_name: e.target.value })} disabled={!isAdmin} maxLength={120} />
                </Field>
              </div>
              <Field label="What you offer" htmlFor="offer">
                <Textarea id="offer" rows={3} value={profile.offer_summary} onChange={(e) => setProfile({ ...profile, offer_summary: e.target.value })} disabled={!isAdmin} maxLength={2000} />
              </Field>
              <Field label="Ideal customer" htmlFor="icp">
                <Textarea id="icp" rows={2} value={profile.ideal_customer} onChange={(e) => setProfile({ ...profile, ideal_customer: e.target.value })} disabled={!isAdmin} maxLength={1000} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Where you work" htmlFor="area" hint="So leads in places you can't serve score lower. Leave empty if anywhere.">
                  <Input
                    id="area"
                    value={profile.service_area}
                    onChange={(e) => setProfile({ ...profile, service_area: e.target.value })}
                    disabled={!isAdmin}
                    maxLength={200}
                    placeholder="Remote, worldwide · or · London and the South East"
                  />
                </Field>
                <Field label="What you don't offer" htmlFor="not-offered" hint="Requests for these score lower.">
                  <Input
                    id="not-offered"
                    value={profile.not_offered}
                    onChange={(e) => setProfile({ ...profile, not_offered: e.target.value })}
                    disabled={!isAdmin}
                    maxLength={500}
                    placeholder="Mobile apps, printing, full-time roles"
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Problems you solve" htmlFor="pains">
                  <TagInput id="pains" value={profile.pain_points} onChange={(v) => setProfile({ ...profile, pain_points: v })} max={8} disabled={!isAdmin} />
                </Field>
                <Field label="Competitors / alternatives" htmlFor="comps">
                  <TagInput id="comps" value={profile.competitors} onChange={(v) => setProfile({ ...profile, competitors: v })} max={8} disabled={!isAdmin} />
                </Field>
              </div>
            </CardBody>
            {isAdmin && (
              <CardFooter>
                <Button
                  size="sm"
                  loading={busy === 'profile'}
                  onClick={() =>
                    save('profile', {
                      ...profile,
                      website_url: profile.website_url.trim() || null,
                      product_name: profile.product_name.trim() || null,
                      offer_summary: profile.offer_summary.trim() || null,
                      ideal_customer: profile.ideal_customer.trim() || null,
                      service_area: profile.service_area.trim() || null,
                      not_offered: profile.not_offered.trim() || null,
                    })
                  }
                >
                  Save profile
                </Button>
              </CardFooter>
            )}
          </Card>

          <Card id="section-reply" className="scroll-mt-6">
            <CardHeader title="Reply style" description="Defaults for AI drafts. You can change tone per reply." />
            <CardBody className="space-y-4">
              <div>
                <p className="mb-2 text-[13px] font-bold">Default tone</p>
                <Segmented value={tone} onChange={setTone} options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t].label }))} />
                <p className="mt-1.5 text-xs text-muted">{TONE_LABELS[tone].description}</p>
              </div>
              <Field label="Sign-off (optional)" htmlFor="sig" hint="Added only where it fits the platform, e.g. “Sam, I run a small UX studio”.">
                <Input id="sig" value={signature} onChange={(e) => setSignature(e.target.value)} disabled={!isAdmin} maxLength={200} />
              </Field>
            </CardBody>
            {isAdmin && (
              <CardFooter>
                <Button size="sm" loading={busy === 'reply'} onClick={() => save('reply', { reply_tone: tone, reply_signature: signature.trim() || null })}>
                  Save reply style
                </Button>
              </CardFooter>
            )}
          </Card>

          <Card id="section-scans" className="scroll-mt-6">
            <CardHeader
              title="Automatic scans"
              description="New leads arrive in your inbox without pressing Scan now. Each scan uses searches from your monthly allowance."
              action={limits.scans.mode === 'always' ? <Badge tone="lemon">Pro</Badge> : undefined}
            />
            <CardBody>
              {limits.scans.paused ? (
                <p className="text-[13px] text-muted">Automatic scans are paused for every workspace right now. Scan now on the Listening page still works.</p>
              ) : limits.scans.mode === 'toggle' ? (
                <div className="flex items-center justify-between gap-4 rounded-2xl bg-canvas px-4 py-3.5 ring-1 ring-inset ring-ink/[0.06]">
                  <div>
                    <p className="text-[13px] font-bold">Scan {limits.scans.interval === 'daily' ? 'every day' : limits.scans.interval}</p>
                    <p className="text-xs text-muted">Reads every platform you listen on once a day. Turn it off to scan only when you press Scan now.</p>
                  </div>
                  <Switch
                    label="Scan automatically"
                    checked={autoScan}
                    disabled={!isAdmin || busy === 'scans'}
                    onCheckedChange={async (on) => {
                      setAutoScan(on);
                      setBusy('scans');
                      const res = await updateWorkspace(ws.id, { auto_scan: on });
                      setBusy(null);
                      if (!res.ok) {
                        setAutoScan(!on);
                        toast.error(res.error);
                      } else toast.success(on ? 'Automatic scans on' : 'Automatic scans off');
                    }}
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 rounded-2xl bg-canvas px-4 py-3.5 ring-1 ring-inset ring-ink/[0.06]">
                  <div>
                    <p className="text-[13px] font-bold">Scans {limits.scans.interval} on the {limits.planName} plan</p>
                    <p className="text-xs text-muted">
                      Pro and Agency can scan daily and choose when it runs.{' '}
                      <Link href="/app/billing" className="font-semibold text-ink underline decoration-lemon decoration-2 underline-offset-2">
                        Upgrade
                      </Link>
                    </p>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          <Card id="section-notifications" className="scroll-mt-6">
            <CardHeader
              title="Notifications"
              description="Get hot leads the moment they're found."
              action={!limits.alerts ? <Badge tone="lemon">Pro</Badge> : undefined}
            />
            <CardBody className="space-y-5">
              <Field
                label="Slack or Discord webhook URL"
                htmlFor="webhook"
                hint={
                  limits.alerts ? (
                    'Create an incoming webhook in Slack (or a channel webhook in Discord) and paste it here.'
                  ) : (
                    <>
                      Instant alerts are on Pro and Agency. <Link href="/app/billing" className="font-semibold text-ink underline decoration-lemon decoration-2 underline-offset-2">Upgrade</Link>
                    </>
                  )
                }
              >
                <div className="relative">
                  <Input id="webhook" value={webhook} onChange={(e) => setWebhook(e.target.value)} disabled={!isAdmin || !limits.alerts} placeholder="https://hooks.slack.com/services/…" />
                  {!limits.alerts && <Lock className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" weight="bold" />}
                </div>
              </Field>
              {limits.alerts && (
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="alert-min" className="text-[13px] font-bold">
                      Alert when score is at least
                    </label>
                    <span className="rounded-full bg-lemon px-2 py-0.5 text-[13px] font-bold tabular-nums">{alertMin}+</span>
                  </div>
                  <input id="alert-min" type="range" min={50} max={95} step={5} value={alertMin} onChange={(e) => setAlertMin(Number(e.target.value))} disabled={!isAdmin} className="mt-3 w-full accent-[rgb(var(--ink))]" />
                </div>
              )}
              <div className="flex items-center justify-between gap-4 rounded-2xl bg-canvas px-4 py-3.5 ring-1 ring-inset ring-ink/[0.06]">
                <div>
                  <p className="text-[13px] font-bold">Daily email digest</p>
                  <p className="text-xs text-muted">A morning summary of new signals above your inbox threshold, sent to every member.</p>
                </div>
                <Switch label="Daily email digest" checked={digest} onCheckedChange={setDigest} disabled={!isAdmin} />
              </div>
            </CardBody>
            {isAdmin && (
              <CardFooter className="justify-between">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!limits.alerts || !ws.slack_webhook_url}
                  loading={busy === 'test'}
                  onClick={async () => {
                    setBusy('test');
                    const res = await sendTestAlert(ws.id);
                    setBusy(null);
                    if (!res.ok) toast.error(res.error);
                    else toast.success('Test alert sent');
                  }}
                >
                  <PaperPlaneTilt className="h-4 w-4" weight="bold" /> Send test
                </Button>
                <Button
                  size="sm"
                  loading={busy === 'notify'}
                  onClick={() => save('notify', { email_digest: digest, ...(limits.alerts ? { slack_webhook_url: webhook.trim() || null, alert_min_score: alertMin } : {}) })}
                >
                  Save notifications
                </Button>
              </CardFooter>
            )}
          </Card>

          <Card id="section-team" className="scroll-mt-6">
            <CardHeader
              title="Team"
              description={limits.seats > 1 ? `${seatsUsed} of ${limits.seats} seats used.` : 'Invite teammates and clients on the Agency plan.'}
              action={limits.seats <= 1 ? <Badge tone="lemon">Agency</Badge> : undefined}
            />
            <ul className="divide-y divide-ink/[0.06]">
              {members.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <Avatar name={m.name ?? m.email} src={m.avatar} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold">
                      {m.name ?? m.email} {m.userId === userId && <span className="font-normal text-muted">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-muted">{m.email}</p>
                  </div>
                  <Badge tone={m.role === 'owner' ? 'lilac' : 'neutral'} className="capitalize">
                    {m.role}
                  </Badge>
                  {isAdmin && m.role !== 'owner' && m.userId !== userId && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove ${m.email}`}
                      onClick={async () => {
                        const res = await removeMember(ws.id, m.userId);
                        if (!res.ok) toast.error(res.error);
                        else router.refresh();
                      }}
                    >
                      <X className="h-4 w-4" weight="bold" />
                    </Button>
                  )}
                </li>
              ))}
              {invites.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <Avatar name={i.email} size={28} className="opacity-50" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold">{i.email}</p>
                    <p className="text-xs text-muted">Invitation pending</p>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={async () => {
                      const res = await revokeInvite(ws.id, i.id);
                      if (!res.ok) toast.error(res.error);
                      else router.refresh();
                    }}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
            {isAdmin && (
              <CardFooter className="justify-start">
                <form
                  className="flex w-full gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    start(async () => {
                      const res = await inviteMember(ws.id, inviteEmail);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success(res.data.joinedNow ? 'Added to the workspace' : 'Invitation sent');
                      setInviteEmail('');
                      router.refresh();
                    });
                  }}
                >
                  <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="teammate@company.com" aria-label="Invite by email" disabled={limits.seats <= 1} />
                  <Button type="submit" size="md" variant="secondary" loading={pending} disabled={!inviteEmail.trim() || limits.seats <= 1}>
                    <UserPlus className="h-4 w-4" weight="bold" /> Invite
                  </Button>
                </form>
              </CardFooter>
            )}
          </Card>

          {isOwner && (
            <Card id="section-danger" className="scroll-mt-6 border-danger/25">
              <CardHeader title="Delete workspace" description="Permanently deletes this workspace, its keywords, signals and drafts. This can't be undone." />
              <CardFooter className="bg-danger-soft/50">
                <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                  <Trash className="h-4 w-4" weight="bold" /> Delete workspace
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this workspace?"
        description={
          <>
            Type <span className="font-semibold text-ink">{ws.name}</span> to confirm.
          </>
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirmName.trim() !== ws.name}
              loading={busy === 'delete'}
              onClick={async () => {
                setBusy('delete');
                const res = await deleteWorkspace(ws.id, confirmName);
                setBusy(null);
                if (!res.ok) return void toast.error(res.error);
                toast.success('Workspace deleted');
                router.replace('/app');
                router.refresh();
              }}
            >
              Delete forever
            </Button>
          </>
        }
      >
        <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} aria-label="Workspace name" autoFocus />
      </Dialog>
    </div>
  );
}
