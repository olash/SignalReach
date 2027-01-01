'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

type Setup = { factorId: string; qr: string; secret: string };

/** Turn two-step sign-in (an authenticator app code after the password) on or off. */
export function TwoStepCard() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    createClient()
      .auth.mfa.listFactors()
      .then(({ data }) => {
        if (!live) return;
        setFactorId(data?.totp.find((f) => f.status === 'verified')?.id ?? null);
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  async function start() {
    setBusy(true);
    const supabase = createClient();
    // A setup that was started and never finished blocks a new one with the same name.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'SignalReach' });
    setBusy(false);
    if (error || !data) return toast.error(error?.message ?? 'Could not start the setup.');
    setSetup({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setCode('');
  }

  async function confirm() {
    if (!setup) return;
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) return toast.error('Enter the 6-digit code from your app.');
    setBusy(true);
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId: setup.factorId, code: digits });
    setBusy(false);
    if (error) return toast.error('That code did not work. Check the time on your phone and try the current code.');
    setFactorId(setup.factorId);
    setSetup(null);
    toast.success('Two-step sign-in is on');
  }

  async function turnOff() {
    if (!factorId || !window.confirm('Turn off two-step sign-in? Anyone with your password could then sign in.')) return;
    setBusy(true);
    const { error } = await createClient().auth.mfa.unenroll({ factorId });
    setBusy(false);
    if (error) return toast.error(error.message);
    setFactorId(null);
    toast.success('Two-step sign-in is off');
  }

  return (
    <Card data-testid="two-step">
      <CardHeader
        title="Two-step sign-in"
        description="After your password, ask for a code from an authenticator app (1Password, Google Authenticator, Authy). Someone who learns your password still can't get in."
      />
      <CardBody>
        {!loaded ? null : factorId ? (
          <p className="flex items-center gap-2 text-sm font-medium text-ink">
            <ShieldCheck className="h-5 w-5" weight="fill" /> On. You&apos;ll enter a code from your app each time you sign in.
          </p>
        ) : setup ? (
          <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
            {/* The QR code is an SVG data URL from Supabase. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-xl bg-white p-2 ring-1 ring-ink/10" />
            <div className="space-y-3 text-sm">
              <p>Scan the code with your authenticator app, or enter this key by hand:</p>
              <code data-testid="totp-secret" className="block break-all rounded-lg bg-ink/[0.05] px-3 py-2 font-mono text-[13px]">
                {setup.secret}
              </code>
              <Field label="Code from the app" htmlFor="totp-code">
                <Input id="totp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className="font-mono tracking-[0.3em]" />
              </Field>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">Off.</p>
        )}
      </CardBody>
      {loaded && (
        <CardFooter>
          {factorId ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={turnOff}>
              Turn off
            </Button>
          ) : setup ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setSetup(null)} disabled={busy}>
                Cancel
              </Button>
              <Button size="sm" loading={busy} onClick={confirm}>
                Turn on
              </Button>
            </>
          ) : (
            <Button size="sm" loading={busy} onClick={start}>
              Set up
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
