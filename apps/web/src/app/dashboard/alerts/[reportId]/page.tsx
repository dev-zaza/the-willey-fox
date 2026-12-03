'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function AlertDetailRedirectPage() {
  const params = useParams<{ reportId: string }>();
  const router = useRouter();

  useEffect(() => {
    const target = params.reportId
      ? `/dashboard/messages?reportId=${encodeURIComponent(params.reportId)}`
      : '/dashboard/messages';
    router.replace(target);
  }, [params.reportId, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F1E7D8] text-sm text-[#8A7B67]">
      Opening alert in Inbox…
    </div>
  );
}
