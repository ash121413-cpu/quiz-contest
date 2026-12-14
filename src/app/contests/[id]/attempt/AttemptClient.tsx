'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { recordLeave, submitAnswers } from '../actions';

export type ShownQuestion = {
  id: string;
  body: string;
  choices: { value: number; text: string }[];
};

export default function AttemptClient(props: {
  attemptId: string;
  contestId: string;
  deadlineMs: number;
  serverNowMs: number;
  initialLeaveCount: number;
  questions: ShownQuestion[];
}) {
  const { attemptId, contestId, deadlineMs, serverNowMs, initialLeaveCount, questions } = props;
  const storageKey = `qz-answers-${attemptId}`;
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<string | null>(null);
  const [leaveCount, setLeaveCount] = useState(initialLeaveCount);
  const [pending, startTransition] = useTransition();
  const [remain, setRemain] = useState<number>(Math.ceil((deadlineMs - serverNowMs) / 1000));
  const submitted = useRef(false);
  const lastLeave = useRef(0);

  // 새로 고쳐도 고른 답이 남도록 (같은 응시 이어 풀기)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setAnswers(JSON.parse(saved));
    } catch {}
  }, [storageKey]);

  // 남은 시간 (서버 시각과의 차이를 보정)
  useEffect(() => {
    const skew = serverNowMs - Date.now();
    const tick = () => setRemain(Math.ceil((deadlineMs - (Date.now() + skew)) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [deadlineMs, serverNowMs]);

  // 응시 화면 이탈 기록 (막지 않고 기록만, 공고 2.2-8)
  useEffect(() => {
    const leave = () => {
      if (submitted.current) return;
      const now = Date.now();
      if (now - lastLeave.current < 1000) return; // 탭 전환 때 blur+hidden 이 함께 오는 것을 한 번으로
      lastLeave.current = now;
      recordLeave(attemptId).then((n) => {
        if (typeof n === 'number') setLeaveCount(n);
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    const onBlur = () => {
      if (document.visibilityState === 'visible') leave();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [attemptId]);

  function choose(qid: string, value: number) {
    setAnswers((prev) => {
      const next = { ...prev, [qid]: value };
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  function onSubmit() {
    startTransition(async () => {
      const msg = await submitAnswers(attemptId, answers);
      setResult(msg);
      if (msg.startsWith('제출') || msg.startsWith('지각')) {
        submitted.current = true;
        try {
          localStorage.removeItem(storageKey);
        } catch {}
      }
    });
  }

  const answeredCount = questions.filter((q) => answers[q.id]).length;

  return (
    <>
      <section className="card">
        <p>
          {remain > 0 ? (
            <>
              남은 시간: <strong>{Math.floor(remain / 60)}분 {remain % 60}초</strong>
            </>
          ) : (
            <span className="warn">제한 시간(5분)이 지났습니다. 지금 제출하면 지각으로 기록되어 0점입니다.</span>
          )}
        </p>
        <p className="warn">응시 화면을 {leaveCount}번 벗어났습니다. 이 횟수는 출제자에게 보입니다.</p>
        <p className="muted">
          모든 문항이 한 화면에 있습니다. 고른 답은 제출 단추를 누를 때 한 번에 제출되며, 제출한 뒤에는 고칠 수 없습니다.
        </p>
      </section>

      {questions.map((q, i) => (
        <div className="question" key={q.id} data-testid="attempt-question">
          <p>
            <strong>
              {i + 1}. {q.body}
            </strong>
          </p>
          {q.choices.map((c) => (
            <label key={c.value} data-testid="answer-choice">
              <input
                type="radio"
                name={`q-${q.id}`}
                value={c.value}
                checked={answers[q.id] === c.value}
                onChange={() => choose(q.id, c.value)}
              />{' '}
              {c.text}
            </label>
          ))}
        </div>
      ))}

      <section className="card">
        <p className="muted">
          {answeredCount} / {questions.length} 문항에 답했습니다.
        </p>
        <button type="button" onClick={onSubmit} disabled={pending} data-testid="submit-answers">
          {pending ? '제출 중…' : '답안 제출'}
        </button>
        {result && (
          <p className="result" data-testid="result" style={{ marginTop: 12 }}>
            {result}
          </p>
        )}
        {result && (result.startsWith('제출') || result.startsWith('지각')) && (
          <p>
            <Link href={`/contests/${contestId}`}>대회 화면에서 내 답안과 순위표 보기 →</Link>
          </p>
        )}
      </section>
    </>
  );
}
