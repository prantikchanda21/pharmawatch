'use client';
import { Evidence } from '@/components/analyst/Evidence';
import { useParams } from 'next/navigation';
export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <Evidence id={id} />;
}
