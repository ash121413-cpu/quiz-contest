import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalProblems, rankEntries, hasSuperlative } from '../../src/lib/rules.ts';
import { parseKoreanTime, elapsedSec, revealAt } from '../../src/lib/time.ts';

test('datetime-local 값은 한국 시각으로 해석', () => {
  assert.equal(parseKoreanTime('2026-12-15T09:00')?.toISOString(), '2026-12-15T00:00:00.000Z');
  assert.equal(parseKoreanTime('2026-12-15T09:00:00+09:00')?.toISOString(), '2026-12-15T00:00:00.000Z');
  assert.equal(parseKoreanTime('2026-12-15T00:00:00Z')?.toISOString(), '2026-12-15T00:00:00.000Z');
  assert.equal(parseKoreanTime('내일'), null);
  assert.equal(parseKoreanTime(''), null);
});

test('풀이 시간은 초 단위 버림, 공개 시각은 종료+300초', () => {
  assert.equal(elapsedSec('2026-12-15T00:00:00.000Z', '2026-12-15T00:01:05.999Z'), 65);
  assert.equal(revealAt('2026-12-15T00:10:00Z').toISOString(), '2026-12-15T00:15:00.000Z');
});

test('순위 1,1,3', () => {
  const r = rankEntries([
    { name: 'a', score: 3, elapsed: 50 },
    { name: 'b', score: 5, elapsed: 40 },
    { name: 'c', score: 5, elapsed: 40 },
    { name: 'd', score: 5, elapsed: 41 },
  ]);
  assert.deepEqual(r.map((x) => [x.name, x.rank]), [['b', 1], ['c', 1], ['d', 3], ['a', 4]]);
});

const ok = {
  body: '조선의 첫 임금은?',
  choices: ['태조', '태종', '세종', '정조'],
  criterion: '',
  evidence: '조선을 세운 왕은 태조 이성계이다.',
  evidence_source: '교과서 3쪽',
};
const src = '고려 말 ... 조선을 세운 왕은 태조 이성계이다. 그 뒤 ...';

test('승인 조건: 정상', () => assert.deepEqual(approvalProblems(ok, src), []));
test('승인 조건: 최상급 + 기준 없음', () => {
  assert.equal(hasSuperlative(['가장 큰 섬은?']), true);
  assert.equal(approvalProblems({ ...ok, body: '가장 먼저 즉위한 왕은?' }, src).length, 1);
  assert.equal(approvalProblems({ ...ok, choices: ['최초', 'b', 'c', 'd'] }, src).length, 1);
  assert.equal(approvalProblems({ ...ok, body: '가장 먼저?', criterion: '즉위 연도 기준' }, src).length, 0);
});
test('승인 조건: 근거가 자료에 없음 / 비어 있음', () => {
  assert.equal(approvalProblems({ ...ok, evidence: '없는 문장' }, src).length, 1);
  assert.equal(approvalProblems({ ...ok, evidence: '  ' }, src).length, 1);
});
test('승인 조건: 출처 없음', () => assert.equal(approvalProblems({ ...ok, evidence_source: '' }, src).length, 1));
test('승인 조건: 선택지 중복', () => {
  assert.equal(approvalProblems({ ...ok, choices: ['태조', '태조 ', '세종', '정조'] }, src).length, 1);
  assert.equal(approvalProblems({ ...ok, choices: ['태조', '', '세종', '정조'] }, src).length, 1);
});

test('없는 날짜·시각은 거부(지적 9)', () => {
  assert.equal(parseKoreanTime('2026-02-31T10:00'), null);
  assert.equal(parseKoreanTime('2026-12-15T24:00'), null);
  assert.equal(parseKoreanTime('2026-02-31T10:00:00+09:00'), null);
  assert.equal(parseKoreanTime('2028-02-29T10:00')?.toISOString(), '2028-02-29T01:00:00.000Z');
});
test('근거가 너무 짧으면 승인 불가(지적 11)', () => {
  assert.equal(approvalProblems({ ...ok, evidence: '다.' }, src).length, 1);
});
