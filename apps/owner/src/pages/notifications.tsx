import { useQuery } from '@tanstack/react-query';
import { EmptyState } from '@multtae/ui';
import { api } from '../lib/api';
import { kstDateTime } from '../lib/format';
import { Loading, PageHeader, QueryError } from '../components/ui';

interface N { id: string; type: string; title: string; body: string; deeplink: string | null; createdAt: string }
export default function NotificationsPage() {
  const q = useQuery({ queryKey: ['owner-notifications'], queryFn: () => api.get<N[]>('/owner/notifications') });
  return (
    <div>
      <PageHeader title="알림" />
      {q.isPending ? <Loading /> : q.isError ? <QueryError error={q.error} retry={q.refetch} /> : q.data.length === 0 ? <EmptyState reason="아직 알림이 없어요" /> : (
        <ul className="space-y-2">{q.data.map((n) => <li key={n.id} className="card"><div className="row"><strong>{n.title}</strong><span className="text-xs text-neutral-600">{kstDateTime(n.createdAt)}</span></div><p className="text-base">{n.body}</p></li>)}</ul>
      )}
    </div>
  );
}
