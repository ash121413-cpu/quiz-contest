import 'server-only';

export type AiDraft = {
  body: string;
  choices: string[];
  correct_choice: number;
  criterion: string;
  evidence: string;
  evidence_source: string;
};

const SYSTEM = `너는 퀴즈 출제 도우미다. 사용자가 준 자료만 근거로 한국어 4지선다 문항을 만든다.
반드시 JSON 객체 하나로만 답한다: {"questions":[{"body":"...","choices":["...","...","...","..."],"correct_choice":1,"criterion":"","evidence":"...","evidence_source":"..."}]}
규칙:
- 문항 3~5개.
- choices는 서로 다른 4개. correct_choice는 정답 선택지 번호(1~4).
- evidence는 자료에서 한 글자도 바꾸지 않고 그대로 복사한 문장이다.
- evidence_source는 자료의 출처(자료에 적혀 있으면 그대로, 없으면 "출제자 제공 자료").
- 본문이나 선택지에 "가장, 최초, 최고, 제일, 최대, 최소"가 들어가면 criterion에 무엇으로 잰 것인지, 언제 기준인지 적는다. 아니면 빈 문자열.`;

/** 오픈라우터로 문항 초안 생성. 실패하면 Error를 던진다(호출한 쪽이 「실패」로 보여 줌). */
export async function generateDrafts(sourceText: string): Promise<AiDraft[]> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('AI 키가 설정되지 않았습니다');
  const model = process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `자료:\n${sourceText.slice(0, 12000)}` },
        ],
      }),
    });
  } catch (e) {
    throw new Error(controller.signal.aborted ? 'AI 응답 시간 초과' : 'AI 서버에 연결하지 못했습니다');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`AI 호출 오류(HTTP ${res.status})`);

  const json = await res.json().catch(() => null);
  const content: string | undefined = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('AI 응답이 비어 있습니다');

  let parsed: unknown;
  try {
    const cleaned = content.replace(/^```(?:json)?\s*|\s*```$/g, '');
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('AI 응답을 해석하지 못했습니다');
  }
  const list = (parsed as { questions?: unknown })?.questions;
  if (!Array.isArray(list)) throw new Error('AI 응답 형식이 맞지 않습니다');

  const drafts: AiDraft[] = [];
  for (const item of list.slice(0, 10)) {
    const it = item as Record<string, unknown>;
    const choices = Array.isArray(it.choices) ? it.choices.map((c) => String(c ?? '').slice(0, 500)) : [];
    const correct = Number(it.correct_choice);
    const body = String(it.body ?? '').trim().slice(0, 2000);
    if (!body || choices.length !== 4 || !Number.isInteger(correct) || correct < 1 || correct > 4) continue;
    drafts.push({
      body,
      choices,
      correct_choice: correct,
      criterion: String(it.criterion ?? ''),
      evidence: String(it.evidence ?? ''),
      evidence_source: String(it.evidence_source ?? ''),
    });
  }
  if (drafts.length === 0) throw new Error('AI가 쓸 수 있는 문항을 만들지 못했습니다');
  return drafts;
}
