import type { Metadata } from 'next';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; confirmed?: string }> }) {
  const { next, error, confirmed } = await searchParams;
  return <LoginForm next={next} linkError={error === 'link'} confirmed={confirmed === '1'} />;
}
