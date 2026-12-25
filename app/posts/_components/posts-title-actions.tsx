'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { useEditMode } from '@/components/edit-mode-context';

const PageEditBar = dynamic(() => import('@/components/editing/page-edit-bar'), { ssr: false });

export default function PostsTitleActions() {
  const router = useRouter();
  const { isSignedIn } = useEditMode();

  useEffect(() => {
    if (isSignedIn) router.prefetch('/posts/new');
  }, [isSignedIn, router]);

  return (
    <PageEditBar context="Posts" addLabel="New post" onAdd={() => router.push('/posts/new')} />
  );
}
