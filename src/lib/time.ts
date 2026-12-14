// 시각 처리 (설계 4절). Vercel 서버는 UTC이므로 오프셋 없는 입력은 한국 시각으로 해석한다.

export const LIMIT_SEC = 300; // 응시 제한 시간 5분 (공고 2.2-5)
export const MIN_DURATION_MS = 6 * 60 * 1000; // 대회 길이 하한 (공고 2.2-3)
export const MAX_DURATION_MS = 24 * 60 * 60 * 1000; // 대회 길이 상한

const NO_OFFSET = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** 시각 칸의 값을 Date로. 해석할 수 없으면 null. */
export function parseKoreanTime(raw: string | null | undefined): Date | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const m = s.match(NO_OFFSET);
  if (m) {
    const [, y, mo, d, h, mi, sec] = m;
    if (!validParts(+y, +mo, +d, +h, +mi, +(sec ?? 0))) return null;
    const t = new Date(`${y}-${mo}-${d}T${h}:${mi}:${sec ?? '00'}+09:00`);
    return Number.isNaN(t.getTime()) ? null : t;
  }
  if (WITH_OFFSET.test(s)) {
    const [y, mo, d] = s.slice(0, 10).split('-').map(Number);
    const [h, mi] = s.slice(11, 16).split(':').map(Number);
    if (!validParts(y, mo, d, h, mi, 0)) return null;
    const t = new Date(s);
    return Number.isNaN(t.getTime()) ? null : t;
  }
  return null;
}

/** 2월 31일, 24시처럼 없는 날짜·시각을 거른다(JS Date는 다음 날로 넘겨 버림, docs/REVIEW.md 지적 9) */
function validParts(y: number, mo: number, d: number, h: number, mi: number, sec: number): boolean {
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return false;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d >= 1 && d <= last;
}

const fmt = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** 한국 시각으로 표시 */
export function formatKST(d: Date | string): string {
  return fmt.format(typeof d === 'string' ? new Date(d) : d) + ' (한국 시각)';
}

/** 정답 공개 시각 = 종료 시각 + 제한 시간 (공고 2.3-1) */
export function revealAt(endsAt: Date | string): Date {
  const e = typeof endsAt === 'string' ? new Date(endsAt) : endsAt;
  return new Date(e.getTime() + LIMIT_SEC * 1000);
}

/** 문제 풀이에 걸린 시간(초, 소수점 아래 버림) (공고 2.2-6) */
export function elapsedSec(startedAt: string | Date, submittedAt: string | Date): number {
  const s = new Date(startedAt).getTime();
  const e = new Date(submittedAt).getTime();
  return Math.floor((e - s) / 1000);
}

export type ContestPhase = 'upcoming' | 'running' | 'ended';

export function contestPhase(startsAt: string, endsAt: string, now = new Date()): ContestPhase {
  const t = now.getTime();
  if (t < new Date(startsAt).getTime()) return 'upcoming';
  if (t < new Date(endsAt).getTime()) return 'running';
  return 'ended';
}

export const PHASE_LABEL: Record<ContestPhase, string> = {
  upcoming: '시작 전',
  running: '진행 중',
  ended: '끝남',
};
