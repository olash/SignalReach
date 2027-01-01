'use client';
import { useState } from 'react';
import { SignOut, Trash } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { deleteAccount, signOut, updateProfileName } from '@/lib/actions/account';
import { PASSWORD_HINT, passwordProblem } from '@/lib/password';
import { TwoStepCard } from './two-step-card';
import { createClient } from '@/lib/supabase/client';

export function AccountScreen({ name: initialName, email, hasPassword }: { name: string; email: string; hasPassword: boolean }) {
  const [name, setName] = useState(initialName);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirm, setConfirm] = useState('');

  return (
    <div>
      <PageHeader title="Account" />
      <div className="max-w-[760px] space-y-4 px-4 pb-10 sm:px-8">
        <Card>
          <CardHeader title="Profile" />
          <CardBody className="space-y-4">
            <Field label="Name" htmlFor="name">
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </Field>
            <Field label="Email" htmlFor="email" hint="Contact support to change the email on your account.">
              <Input id="email" value={email} disabled />
            </Field>
          </CardBody>
          <CardFooter>
            <Button
              size="sm"
              loading={busy === 'name'}
              disabled={name.trim() === initialName}
              onClick={async () => {
                setBusy('name');
                const res = await updateProfileName(name);
                setBusy(null);
                if (!res.ok) toast.error(res.error);
                else toast.success('Name updated');
              }}
            >
              Save
            </Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader title={hasPassword ? 'Change password' : 'Set a password'} />
          <CardBody>
            <Field label="New password" htmlFor="new-password" hint={PASSWORD_HINT}>
              <Input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </CardBody>
          <CardFooter>
            <Button
              size="sm"
              loading={busy === 'password'}
              disabled={password.length === 0}
              onClick={async () => {
                const problem = passwordProblem(password);
                if (problem) return toast.error(problem);
                setBusy('password');
                const { error } = await createClient().auth.updateUser({ password });
                setBusy(null);
                if (error) toast.error(error.message);
                else {
                  toast.success('Password updated');
                  setPassword('');
                }
              }}
            >
              Update password
            </Button>
          </CardFooter>
        </Card>

        <TwoStepCard />

        <Card>
          <CardHeader title="Session" />
          <CardFooter className="justify-start bg-transparent">
            <Button variant="secondary" size="sm" onClick={() => void signOut()}>
              <SignOut className="h-4 w-4" weight="bold" /> Sign out
            </Button>
          </CardFooter>
        </Card>

        <Card className="border-danger/25">
          <CardHeader title="Delete account" description="Deletes your account and every workspace you own. Cancel any paid plan first. This can't be undone." />
          <CardFooter className="bg-danger-soft/50">
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash className="h-4 w-4" weight="bold" /> Delete account
            </Button>
          </CardFooter>
        </Card>
      </div>
      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete your account?"
        description={
          <>
            Type <span className="font-semibold text-ink">{email}</span> to confirm.
          </>
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirm.trim().toLowerCase() !== email.toLowerCase()}
              loading={busy === 'delete'}
              onClick={async () => {
                setBusy('delete');
                const res = await deleteAccount(confirm);
                setBusy(null);
                if (res && !res.ok) toast.error(res.error);
              }}
            >
              Delete forever
            </Button>
          </>
        }
      >
        <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Your email" autoFocus />
      </Dialog>
    </div>
  );
}
