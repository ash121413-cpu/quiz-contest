// 규칙 판정 (설계 6~7절). 서버에서만 판정에 쓰고, 화면은 결과만 보여 준다.

export const SUPERLATIVES = ['가장', '최초', '최고', '제일', '최대', '최소'] as const;

export function hasSuperlative(texts: string[]): boolean {
  return texts.some((t) => SUPERLATIVES.some((w) => t.includes(w)));
}

export type DraftForCheck = {
  body: string;
  choices: string[];
  criterion: string;
  evidence: string;
  evidence_source: string;
};

/** 승인 조건 4가지 (공고 2.5-3). 어긴 이유 목록을 돌려준다. 빈 배열이면 승인 가능. */
export function approvalProblems(q: DraftForCheck, sourceText: string): string[] {
  const problems: string[] = [];
  const choices = (q.choices ?? []).map((c) => (c ?? '').trim());

  if (hasSuperlative([q.body, ...choices]) && !q.criterion?.trim()) {
    problems.push('최상급 표현이 있어 판단 기준이 필요함');
  }
  const ev = (q.evidence ?? '').trim();
  if (!ev) {
    problems.push('근거 문장이 없음');
  } else if (ev.length < 5) {
    problems.push('근거 문장이 너무 짧음(5자 이상, 자료에서 문장째 따올 것)');
  } else if (!(sourceText ?? '').includes(ev)) {
    problems.push('근거 문장이 대회 자료에 그대로 있지 않음');
  }
  if (!q.evidence_source?.trim()) {
    problems.push('근거의 출처가 없음');
  }
  if (choices.length !== 4 || choices.some((c) => !c) || new Set(choices).size !== 4) {
    problems.push('선택지 4개가 모두 있고 서로 달라야 함');
  }
  return problems;
}

export type BoardEntry = {
  name: string;
  score: number;
  elapsed: number;
};

export type RankedEntry = BoardEntry & { rank: number };

/** 순위: 점수 내림차순 → 풀이 시간 오름차순. 둘 다 같으면 같은 순위, 다음은 건너뜀(1,1,3). (공고 2.3-4) */
export function rankEntries(entries: BoardEntry[]): RankedEntry[] {
  const sorted = [...entries].sort((a, b) => b.score - a.score || a.elapsed - b.elapsed);
  const out: RankedEntry[] = [];
  sorted.forEach((e, i) => {
    const prev = out[i - 1];
    const rank =
      prev && prev.score === e.score && prev.elapsed === e.elapsed ? prev.rank : i + 1;
    out.push({ ...e, rank });
  });
  return out;
}

/** Fisher–Yates 섞기 (암호학적 난수) */
export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const MIN_APPROVED = 5;
export const MAX_APPROVED = 20;
