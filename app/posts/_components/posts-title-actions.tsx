'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { useEditMode } from '@/components/edit-mode-context';
import { callKeyboard } from '@/lib/call-keyboard';

const PageEditBar = dynamic(() => import('@/components/editing/page-edit-bar'), { ssr: false });

export default function PostsTitleActions() {
  const router = useRouter();
  const { isSignedIn } = useEditMode();

  useEffect(() => {
    if (isSignedIn) router.prefetch('/posts/new');
  }, [isSignedIn, router]);

  return (
    <PageEditBar
      context="Posts"
      addLabel="New post"
      onAdd={() => {
        callKeyboard();
        router.push('/posts/new');
      }}
    />
  );
}
