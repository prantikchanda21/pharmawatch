'use client';
import { useParams } from 'next/navigation';
import { DrugProfile } from '@/components/analyst/Drugs';
export default function Page() {
  const { slug } = useParams<{ slug: string }>();
  return <DrugProfile slug={slug} />;
}
