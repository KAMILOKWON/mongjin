import { describe, expect, it } from 'vitest';
import type { TournamentPublicStatus, TournamentSnapshot } from '../../../src/net/tournamentProtocol';
import { canPlayMove, countdownSeconds, describeCover, formatDelta, formatPoints, lobbyActions, practiceRecordKey, turnSeconds } from './tournamentModel';

const event = { id: 'e1', title: '제2회 천하제일몽진대회', startsAt: Date.parse('2026-10-10T12:00:00Z'), endsAt: Date.parse('2026-10-10T13:00:00Z') };
const config = { ...event, registrationStartsAt: 0, registrationEndsAt: 5_000, minimumParticipants: 8, minimumRankedMatches: 3 } as never;
const status = (phase: TournamentPublicStatus['phase'], extra: Partial<TournamentPublicStatus> = {}): TournamentPublicStatus => ({
  protocolVersion: 2, config, phase, serverNow: 0, entrantCount: 0, registrationCount: 5, nextTournament: null, ...extra,
} as TournamentPublicStatus);
const snap = (extra: Partial<TournamentSnapshot>): TournamentSnapshot => ({
  protocolVersion: 2, config, phase: 'active', serverNow: 0, eligible: true, registered: false, joined: false, registrationCount: 0,
  nextTournament: null, status: 'idle', queuedAt: null, meId: 'me', match: null, standings: [], standingsTotal: 0, myStanding: null, activeHumans: 0, ...extra,
} as TournamentSnapshot);

describe('홈 대국판 안내창', () => {
  it('단계마다 알맞은 상태와 행동을 보여준다', () => {
    expect(describeCover(status('recruiting'))).toMatchObject({ eyebrow: '참가 신청 중', action: '대회 보기', detail: '신청 5명\n최소 8명', key: 'e1:recruiting' });
    expect(describeCover(status('confirmed'))?.eyebrow).toBe('개최 확정');
    expect(describeCover(status('active'))).toMatchObject({ action: '대회 입장', eyebrow: '진행 중' });
    expect(describeCover(status('finished'))?.action).toBe('최종 순위');
  });
  it('취소된 대회는 다음 대회 일정을 안내한다', () => {
    const next = { ...event, id: 'e2', startsAt: Date.parse('2026-10-20T12:00:00Z'), endsAt: Date.parse('2026-10-20T13:00:00Z') };
    expect(describeCover(status('cancelled', { nextTournament: next }))?.detail).toMatch(/^다음 대회 /);
  });
  it('대회가 없으면 보여주지 않고, 다음 대회만 있으면 예정으로 보여준다', () => {
    expect(describeCover(status('disabled', { config: null }))).toBeNull();
    expect(describeCover(status('disabled', { config: null, nextTournament: event }))).toMatchObject({ eyebrow: '예정', tournamentId: 'e1' });
    expect(describeCover(null)).toBeNull();
  });
  it('단계가 바뀌면 닫아 둔 안내를 다시 열 수 있도록 키가 달라진다', () => {
    expect(describeCover(status('recruiting'))!.key).not.toBe(describeCover(status('active'))!.key);
  });
});

describe('점수 표기', () => {
  it('마이너스 점수와 소수를 읽기 쉽게 보여준다', () => {
    expect(formatPoints(-12.34)).toBe('−12.3');
    expect(formatPoints(0)).toBe('0');
    expect(formatPoints(-0.04)).toBe('0');
    expect(formatDelta(16)).toBe('+16');
    expect(formatDelta(-16.26)).toBe('−16.3');
    expect(formatDelta(0)).toBe('0');
  });
});

describe('참가 동작', () => {
  it('신청과 입장을 구분한다', () => {
    expect(lobbyActions(snap({ phase: 'recruiting' }), 0)).toEqual({ primary: 'register', canUnregister: false });
    expect(lobbyActions(snap({ phase: 'recruiting', registered: true }), 0)).toEqual({ primary: null, canUnregister: true });
    expect(lobbyActions(snap({ phase: 'active', registered: true }), 0).primary).toBe('join');
    expect(lobbyActions(snap({ phase: 'active' }), 0).primary).toBe('join');
    expect(lobbyActions(snap({ phase: 'active' }), 9_000).primary).toBe('join');
    expect(lobbyActions(snap({ phase: 'active', eligible: false }), 9_000).primary).toBe('unavailable');
    expect(lobbyActions(snap({ phase: 'active', status: 'queued' }), 0).primary).toBeNull();
    expect(lobbyActions(snap({ phase: 'recruiting' }), 9_000).primary).toBe('closed');
    expect(lobbyActions(snap({ phase: 'cancelled' }), 0).primary).toBeNull();
    expect(lobbyActions(snap({ phase: 'recruiting', eligible: false }), 0).primary).toBe('unavailable');
  });
});

describe('서버 카운트다운과 수 제한', () => {
  const match = (extra: object) => ({ id: 'm1', side: 'BLACK', status: 'playing', startsAt: 10_000, turnDeadline: 70_000, ...extra }) as never;
  it('시작 시각 전에는 수를 둘 수 없다', () => {
    expect(canPlayMove(snap({ status: 'playing', match: match({}) }), 9_999)).toBe(false);
    expect(canPlayMove(snap({ status: 'playing', match: match({}) }), 10_000)).toBe(true);
    expect(canPlayMove(snap({ status: 'countdown', match: match({ status: 'countdown' }) }), 20_000)).toBe(false);
    expect(canPlayMove(snap({ status: 'queued', match: null }), 20_000)).toBe(false);
  });
  it('카운트다운과 수 제한 시계는 서버 시각으로 센다', () => {
    expect(countdownSeconds(match({ status: 'countdown' }), 7_200)).toBe(3);
    expect(countdownSeconds(match({}), 7_200)).toBeNull();
    expect(turnSeconds(match({}), 60_500)).toBe(10);
    expect(turnSeconds(match({ turnDeadline: null }), 60_500)).toBeNull();
    expect(turnSeconds(match({ status: 'countdown' }), 0)).toBeNull();
  });
});
describe('훈련 기록 키', () => {
  it('중단 기록이 나중의 완료 기록을 막지 않는다', () => {
    const sent = new Set<string>();
    const send = (reason: 'completed' | 'interrupted' | 'resign', moves: number) => {
      const key = practiceRecordKey('p1', reason, moves);
      if (sent.has(key)) return false;
      sent.add(key);
      return true;
    };
    expect(send('interrupted', 3)).toBe(true);
    expect(send('interrupted', 3)).toBe(false);
    expect(send('interrupted', 5)).toBe(true);
    expect(send('completed', 9)).toBe(true);
    expect(send('completed', 11)).toBe(false);
  });
});
