import 'server-only';
import { headers } from 'next/headers';

/** 현재 요청의 주소(배포 주소 또는 localhost). 깃허브 로그인 뒤 돌아올 주소를 만들 때 씀. */
export async function currentOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
