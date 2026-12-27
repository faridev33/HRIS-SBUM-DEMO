import { LoginView } from '@/components/shared/LoginView';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = typeof params.next === 'string' ? params.next : '/';
  return <LoginView nextPath={nextPath} />;
}
