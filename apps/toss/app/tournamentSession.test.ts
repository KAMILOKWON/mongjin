import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../../../src/core/config';
import { initialState, legalMoves } from '../../../src/core/rules';
import type { Move } from '../../../src/core/types';
import type { TournamentConfigView, TournamentMatchView, TournamentSnapshot } from '../../../src/net/tournamentProtocol';
import { TournamentSession, isPracticeOver, type ConnectionLike, type SessionCallbacks, type TournamentEntryIntent } from './tournamentSession';

const config: TournamentConfigView = {
  id: 'e1', title: '대회', startsAt: 0, endsAt: 100_000,
  registrationStartsAt: 0, registrationEndsAt: 100_000, minimumParticipants: 2, minimumRankedMatches: 3,
  startingScore: 0, eloK: 32, eloScale: 400, matchCountdownMs: 5_000,
  moveTimeMs: 60_000, reconnectGraceMs: 20_000, isInaugural: false,
  rewardDescription: '', resultCountdownMs: 0, waitMs: 0,
};
const snapshot = (extra: Partial<TournamentSnapshot> = {}): TournamentSnapshot => ({
  protocolVersion: 2, config, phase: 'active', serverNow: 10_000, eligible: true, registered: true, joined: true,
  registrationCount: 2, nextTournament: null, status: 'idle', queuedAt: null, meId: 'me', match: null,
  standings: [], standingsTotal: 0, myStanding: null, activeHumans: 2, ...extra,
});
const queued = (queuedAt = 9_000) => snapshot({ status: 'queued', queuedAt });
const match = (extra: Partial<TournamentMatchView> = {}): TournamentMatchView => ({
  id: 'm1', side: 'BLACK', opponentName: 'opponent', status: 'preparing', state: initialState(DEFAULT_CONFIG),
  startsAt: null, ready: false, opponentReady: false, countsForScore: true, opponentCountsForScore: true,
  scoredMatchNumber: 1, turnDeadline: null, opponentConnected: true, result: null, finishedAt: null, ...extra,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const sessions: TournamentSession[] = [];
function harness(intent: TournamentEntryIntent = 'view') {
  let callbacks!: SessionCallbacks;
  const inference = deferred<Move>();
  const client = {
    connect: vi.fn(() => { callbacks.onStatus('connecting'); callbacks.onStatus('connected'); }),
    close: vi.fn(), reconnect: vi.fn(), send: vi.fn<ConnectionLike['send']>(() => true), selectTournament: vi.fn(() => true),
    practiceMove: vi.fn<ConnectionLike['practiceMove']>(() => inference.promise), sendPresence: vi.fn(() => true),
  } satisfies ConnectionLike;
  const createConnection = vi.fn((next: SessionCallbacks) => { callbacks = next; return client; });
  const record = vi.fn(async () => ({ saved: true as const, completed: false, completedCount: 0 }));
  let id = 0;
  const createId = vi.fn(() => `practice-${++id}`);
  const session = new TournamentSession({ createConnection, record, createId, report: vi.fn(async () => true), now: () => 10_000 });
  sessions.push(session);
  session.attach('e1', intent);
  const receive = (value: TournamentSnapshot) => callbacks.onSnapshot(value);
  const types = () => client.send.mock.calls.map(([message]) => message.type);
  return { session, client, record, createId, createConnection, inference, receive, types, callbacks: () => callbacks };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { sessions.splice(0).forEach(session => session.dispose()); vi.useRealTimers(); });

describe('Toss 앱 루트 대회 세션', () => {
  it('홈의 활성 대회 입장은 새 상태에서 한 번만 JOIN하고 서버의 늦은 등록을 사용한다', () => {
    const h = harness('join');
    h.receive(snapshot({ registered: false }));
    h.receive(snapshot({ registered: false }));
    expect(h.types()).toEqual(['TOURNAMENT_JOIN']);
    h.receive(queued());
    expect(h.session.getState().practice).not.toBeNull();
  });
  it('취소 후 홈에서 다시 누른 입장은 fresh idle의 취소 사유와 무관하게 JOIN한다', () => {
    const h = harness();
    h.receive(queued());
    h.session.pause();
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    h.session.detach();
    h.session.attach('e1', 'join');
    expect(h.types().filter(type => type === 'TOURNAMENT_JOIN')).toHaveLength(0);
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    expect(h.types().filter(type => type === 'TOURNAMENT_JOIN')).toHaveLength(1);
  });
  it('결과 뒤 홈에서 다시 누른 입장은 fresh result에서 JOIN한다', () => {
    const h = harness();
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.attach('e1', 'join');
    expect(h.types()).not.toContain('TOURNAMENT_JOIN');
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    expect(h.types().filter(type => type === 'TOURNAMENT_JOIN')).toHaveLength(1);
  });
  it('링크·홈 진입(view)은 모집 중 미신청 상태가 반복되고 재접속·복귀해도 신청이나 입장을 보내지 않는다', () => {
    const recruiting = () => snapshot({ phase: 'recruiting', registered: false, joined: false });
    const h = harness('view');
    h.receive(recruiting());
    h.receive(recruiting());
    h.callbacks().onStatus('disconnected');
    h.callbacks().onStatus('connected');
    h.receive(recruiting());
    h.session.setVisible(false);
    h.session.setVisible(true);
    h.receive(recruiting());
    h.session.detach();
    h.session.attach('e1');
    h.receive(recruiting());
    expect(h.types()).toEqual([]);
  });
  it('사용자가 참가 신청을 누르면 REGISTER를 한 번만 보내고 JOIN하지 않는다', () => {
    const h = harness('view');
    h.receive(snapshot({ phase: 'recruiting', registered: false, joined: false }));
    expect(h.session.register()).toBe(true);
    expect(h.session.getState().pending).toBe('register');
    h.receive(snapshot({ phase: 'recruiting', registered: true, joined: false }));
    h.receive(snapshot({ phase: 'recruiting', registered: true, joined: false }));
    expect(h.types()).toEqual(['TOURNAMENT_REGISTER']);
    expect(h.session.getState().pending).toBeNull();
  });

  it('보기·비활성·이미 대기·취소·연결 끊김은 참가 의도를 실행하거나 되살리지 않는다', () => {
    const view = harness(); view.receive(snapshot());
    expect(view.types()).not.toContain('TOURNAMENT_JOIN');
    const inactive = harness('join'); inactive.receive(snapshot({ phase: 'scheduled' })); inactive.receive(snapshot());
    expect(inactive.types()).not.toContain('TOURNAMENT_JOIN');
    const waiting = harness('join'); waiting.receive(queued()); waiting.receive(queued());
    expect(waiting.types()).not.toContain('TOURNAMENT_JOIN');
    const cancelled = harness('join'); cancelled.session.pause(); cancelled.receive(snapshot());
    expect(cancelled.types()).not.toContain('TOURNAMENT_JOIN');
    const reconnect = harness('join'); reconnect.callbacks().onStatus('disconnected'); reconnect.callbacks().onStatus('connected'); reconnect.receive(snapshot());
    expect(reconnect.types()).not.toContain('TOURNAMENT_JOIN');
  });
  it('JOIN 성공 스냅샷에서만 훈련을 자동 시작하고 반복 상태와 재접속은 판을 바꾸지 않는다', () => {
    const h = harness();
    h.receive(snapshot());
    h.session.join();
    expect(h.session.getState().practice).toBeNull();
    h.receive(queued());
    const board = h.session.getState().practice;
    h.receive(queued());
    h.callbacks().onStatus('disconnected');
    h.callbacks().onStatus('connected');
    h.receive(queued());
    expect(h.createId).toHaveBeenCalledTimes(1);
    expect(h.session.getState().practice).toBe(board);
    expect(h.session.getState().pending).toBeNull();
  });

  it('실패한 JOIN은 훈련이나 응답 대기 타이머를 만들지 않는다', () => {
    const h = harness();
    h.receive(snapshot());
    h.client.send.mockReturnValue(false);
    expect(h.session.join()).toBe(false);
    expect(h.session.getState()).toMatchObject({ practice: null, pending: null });
    expect(h.session.getState().error).not.toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('앱 안에서 화면을 떠나면 추론을 중단·저장하고 같은 연결과 훈련판을 이어 쓴다', async () => {
    const h = harness();
    h.receive(queued());
    const firstMove = legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!;
    h.session.playMove(firstMove);
    const board = h.session.getState().practice!;
    const signal = h.client.practiceMove.mock.calls[0]![2]!;
    h.session.detach();
    expect(signal.aborted).toBe(true);
    expect(h.session.getState()).toMatchObject({ detailOpen: false, snapshot: { status: 'queued' }, practiceSuspended: true });
    expect(h.record).toHaveBeenCalledWith(board.id, board.state.history, 'interrupted', { keepalive: false });
    expect(h.types()).not.toContain('TOURNAMENT_PAUSE');
    expect(h.client.close).not.toHaveBeenCalled();
    h.inference.resolve(legalMoves(board.state, DEFAULT_CONFIG)[0]!);
    await Promise.resolve();
    expect(h.session.getState().practice).toBe(board);
    h.session.attach('e1');
    expect(h.createConnection).toHaveBeenCalledTimes(1);
    expect(h.session.getState().practice).toBe(board);
    expect(h.session.getState().practiceSuspended).toBe(false);
    expect(h.client.practiceMove).toHaveBeenCalledTimes(2);
  });

  it('매칭 후 NEXT는 중단된 같은 훈련판을 재개한다', () => {
    const h = harness();
    h.receive(queued());
    h.session.playMove(legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!);
    const board = h.session.getState().practice;
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.session.getState().practiceSuspended).toBe(true);
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.next();
    h.receive(queued(15_000));
    expect(h.session.getState().practice).toBe(board);
    expect(h.session.getState().practiceSuspended).toBe(false);
    expect(h.createId).toHaveBeenCalledTimes(1);
    expect(h.types()).toContain('TOURNAMENT_NEXT');
  });

  it('인간전 결과→다른 화면→같은 대회 복귀→NEXT에서 저장한 미완료 판과 수순을 재개한다', async () => {
    const h = harness();
    h.receive(queued());
    h.session.playMove(legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!);
    const board = h.session.getState().practice!;
    const history = [...board.state.history];
    h.receive(snapshot({ status: 'preparing', match: match() }));
    await Promise.resolve();
    expect(h.record).toHaveBeenCalledWith(board.id, history, 'interrupted', { keepalive: false });
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.detach();
    expect(h.client.close).toHaveBeenCalledTimes(1);
    expect(h.session.getState()).toMatchObject({ connection: 'disconnected', snapshot: null, practiceSuspended: true });
    expect(h.session.getState().practice).toBe(board);
    h.session.attach('e1');
    expect(h.createConnection).toHaveBeenCalledTimes(2);
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.next();
    h.receive(queued(20_000));
    expect(h.session.getState().practice?.id).toBe(board.id);
    expect(h.session.getState().practice?.state.history).toEqual(history);
    expect(h.session.getState().practiceSuspended).toBe(false);
    expect(h.createId).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.types()).not.toContain('TOURNAMENT_JOIN');
  });

  it('상세가 닫힌 동안 idle 응답으로 연결이 종료돼도 중단 저장한 판을 다음 입장에 보존한다', async () => {
    const h = harness();
    h.receive(queued());
    h.session.playMove(legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!);
    const board = h.session.getState().practice!;
    h.session.detach();
    await Promise.resolve();
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    expect(h.client.close).toHaveBeenCalledTimes(1);
    expect(h.session.getState().practice).toBe(board);
    h.session.attach('e1');
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    expect(h.session.getState().practice).toBe(board);
    expect(h.types()).not.toContain('TOURNAMENT_JOIN');
    h.session.join();
    h.receive(queued(20_000));
    expect(h.session.getState().practice).toBe(board);
    expect(h.session.getState().practiceSuspended).toBe(false);
    expect(h.createId).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledTimes(1);
  });

  it('명시적인 새 대회와 dispose는 보존된 이전 판을 해제한다', () => {
    const h = harness();
    h.receive(queued());
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.detach();
    expect(h.session.getState().practice).not.toBeNull();
    h.session.attach('e2');
    expect(h.session.getState().practice).toBeNull();
    h.receive(snapshot({ config: { ...config, id: 'e2' }, status: 'queued', queuedAt: 20_000 }));
    expect(h.session.getState().practice?.id).toBe('practice-2');
    h.session.dispose();
    expect(h.session.getState()).toMatchObject({ practice: null, practiceSave: null });
  });

  it('훈련 종료를 선택한 같은 대기에서 반복 스냅샷이 자동 새 판을 만들지 않는다', () => {
    const h = harness();
    h.receive(queued());
    h.session.quitPractice();
    h.receive(queued());
    h.session.detach();
    h.session.attach('e1');
    expect(h.session.getState().practice).toBeNull();
    expect(h.createId).toHaveBeenCalledTimes(1);
    h.receive(queued(16_000));
    expect(h.createId).toHaveBeenCalledTimes(2);
  });

  it('완료 훈련→인간전→NEXT는 실패한 저장 결과를 보존하고 재시도 확인 뒤 한 번 새 판을 연다', async () => {
    const h = harness();
    const save = deferred<{ saved: true; completed: boolean; completedCount: number }>();
    h.record.mockImplementation(() => save.promise);
    const whitePath = [{ r: 0, c: 3 }, { r: 0, c: 2 }, { r: 0, c: 1 }, { r: 0, c: 0 }, { r: 1, c: 0 }, { r: 2, c: 0 }, { r: 3, c: 0 }];
    let white = { r: 0, c: 4 };
    h.client.practiceMove.mockImplementation(async () => {
      const to = whitePath.shift()!;
      const move: Move = { kind: 'MOVE', from: white, to };
      white = to;
      return move;
    });
    h.receive(queued());
    for (let row = 8; row > 0; row--) {
      expect(h.session.playMove({ kind: 'MOVE', from: { r: row, c: 4 }, to: { r: row - 1, c: 4 } })).toBe(true);
      await Promise.resolve(); await Promise.resolve();
    }
    const terminal = h.session.getState().practice!;
    expect(isPracticeOver(terminal)).toBe(true);
    expect(h.record).toHaveBeenCalledWith(terminal.id, terminal.state.history, 'completed', { keepalive: false });
    h.receive(snapshot({ status: 'preparing', match: match() }));
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.detach();
    expect(h.session.getState().practice).toBe(terminal);
    expect(h.session.getState().practiceSave).toMatchObject({ id: terminal.id, status: 'saving' });
    save.reject(new Error('record unavailable'));
    await Promise.resolve(); await Promise.resolve();
    expect(h.session.getState().practiceSave).toMatchObject({ id: terminal.id, status: 'failed' });
    h.session.attach('e1');
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    const failedReceipt = h.session.getState().practiceSave;
    h.session.detach();
    expect(h.session.getState().practiceSave).toBe(failedReceipt);
    h.session.attach('e1');
    h.receive(snapshot({ status: 'result', match: match({ status: 'finished' }) }));
    h.session.next();
    h.receive(queued(20_000));
    expect(h.session.getState().practice).toBe(terminal);
    expect(h.createId).toHaveBeenCalledTimes(1);
    expect(h.session.getState().practiceSave).toMatchObject({ id: terminal.id, status: 'failed' });
    h.session.startPractice();
    h.receive(queued(20_000));
    expect(h.session.getState().practice).toBe(terminal);
    const retry = deferred<{ saved: true; completed: boolean; completedCount: number }>();
    h.record.mockImplementation(() => retry.promise);
    h.session.retrySave();
    expect(h.session.getState().practice).toBe(terminal);
    retry.resolve({ saved: true, completed: true, completedCount: 1 });
    await Promise.resolve(); await Promise.resolve();
    expect(h.createId).toHaveBeenCalledTimes(2);
    expect(h.session.getState().practice?.id).not.toBe(terminal.id);
    expect(h.session.getState().practice?.state.history).toHaveLength(0);
    h.receive(queued(20_000));
    expect(h.createId).toHaveBeenCalledTimes(2);
  });

  it('앱 밖으로 가도 대기를 유지하고 돌아와도 자동 JOIN하지 않는다', () => {
    const h = harness();
    h.receive(queued());
    h.session.setVisible(false);
    h.session.setVisible(false);
    expect(h.client.sendPresence).toHaveBeenCalledWith('background');
    expect(h.types()).not.toContain('TOURNAMENT_PAUSE');
    expect(h.session.getState().practiceSuspended).toBe(true);
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    h.session.setVisible(true);
    h.receive(snapshot({ pausedReason: 'cancelled' }));
    expect(h.types()).not.toContain('TOURNAMENT_JOIN');
    expect(h.client.reconnect).toHaveBeenCalledTimes(1);
    h.session.join();
    expect(h.types().at(-1)).toBe('TOURNAMENT_JOIN');
  });

  it.each(['background_expired', 'ended'] as const)('%s로 종료된 대기는 가시성 변화로 재대기하지 않는다', (pausedReason) => {
    const h = harness();
    h.receive(queued());
    h.session.setVisible(false);
    h.receive(snapshot({ pausedReason, phase: pausedReason === 'ended' ? 'finished' : 'active' }));
    h.session.setVisible(true);
    expect(h.session.getState().snapshot?.status).toBe('idle');
    expect(h.types()).not.toContain('TOURNAMENT_JOIN');
  });

  it('가려진 상세와 앱 내 다른 화면에서는 READY를 보내지 않는다', () => {
    const h = harness();
    h.receive(queued());
    h.session.detach();
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types()).not.toContain('TOURNAMENT_READY');
    h.session.setVisible(false);
    h.session.attach('e1');
    expect(h.types()).not.toContain('TOURNAMENT_READY');
    h.session.setVisible(true);
    expect(h.client.send).toHaveBeenCalledWith({ type: 'TOURNAMENT_READY', matchId: 'm1' });
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types().filter(type => type === 'TOURNAMENT_READY')).toHaveLength(1);
  });

  it('연결이 끊긴 상태는 READY하지 않고 전송 실패는 연결 복구 후 다시 시도한다', () => {
    const h = harness();
    h.callbacks().onStatus('disconnected');
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types()).not.toContain('TOURNAMENT_READY');
    h.client.send.mockReturnValueOnce(false);
    h.callbacks().onStatus('connected');
    expect(h.types()).not.toContain('TOURNAMENT_READY');
    h.receive(snapshot({ status: 'preparing', match: match() }));
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types().filter(type => type === 'TOURNAMENT_READY')).toHaveLength(2);
    h.callbacks().onStatus('disconnected');
    h.callbacks().onStatus('connected');
    expect(h.types().filter(type => type === 'TOURNAMENT_READY')).toHaveLength(2);
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types().filter(type => type === 'TOURNAMENT_READY')).toHaveLength(3);
  });

  it('재접속 foreground를 READY보다 먼저 보내고 목적지 메타데이터를 싣지 않는다', () => {
    const h = harness();
    h.receive(queued());
    h.callbacks().onStatus('disconnected');
    h.callbacks().onStatus('connected');
    const presenceCall = h.client.sendPresence.mock.invocationCallOrder.at(-1)!;
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.client.sendPresence.mock.calls.every(args => args.length === 0)).toBe(true);
    expect(presenceCall).toBeLessThan(h.client.send.mock.invocationCallOrder.at(-1)!);
    expect(h.client.send).toHaveBeenLastCalledWith({ type: 'TOURNAMENT_READY', matchId: 'm1' });
  });

  it('다른 대회 선택 중 이전 경기의 늦은 스냅샷을 무시하고 새 경기만 준비한다', () => {
    const h = harness();
    h.receive(queued());
    h.session.detach();
    h.receive(snapshot({ status: 'preparing', match: match() }));
    h.session.attach('e2');
    expect(h.client.selectTournament).toHaveBeenCalledWith('e2');
    expect(h.session.getState().snapshot).toBeNull();
    h.receive(snapshot({ status: 'preparing', match: match() }));
    expect(h.types()).not.toContain('TOURNAMENT_READY');
    h.receive(snapshot({ config: { ...config, id: 'e2' }, status: 'preparing', match: match({ id: 'm2' }) }));
    expect(h.client.send).toHaveBeenCalledWith({ type: 'TOURNAMENT_READY', matchId: 'm2' });
  });

  it('공식 경기로 전환된 뒤 도착한 훈련 AI 응답은 판을 바꾸지 않는다', async () => {
    const h = harness();
    h.receive(queued());
    h.session.playMove(legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!);
    const board = h.session.getState().practice!;
    h.receive(snapshot({ status: 'preparing', match: match() }));
    h.inference.resolve(legalMoves(board.state, DEFAULT_CONFIG)[0]!);
    await Promise.resolve();
    expect(h.session.getState().practice).toBe(board);
    expect(h.session.getState().practiceSuspended).toBe(true);
  });

  it('중단된 AI 오류와 반복 화면 전환은 오류·중단 기록을 중복시키지 않는다', async () => {
    const h = harness();
    h.receive(queued());
    h.session.playMove(legalMoves(h.session.getState().practice!.state, DEFAULT_CONFIG)[0]!);
    h.session.detach();
    h.inference.reject(new Error('late old request'));
    await Promise.resolve(); await Promise.resolve();
    h.session.attach('e1');
    h.session.detach();
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.session.getState().practiceError).toBe('');
  });

  it('명시적 취소는 기권하지 않고 등록 후 자동 입장 의도를 해제한다', () => {
    const h = harness();
    h.receive(snapshot({ registered: false }));
    h.session.registerAndJoin();
    h.session.pause();
    h.receive(snapshot());
    expect(h.types()).toEqual(['TOURNAMENT_REGISTER', 'TOURNAMENT_PAUSE']);
    expect(h.types()).not.toContain('TOURNAMENT_RESIGN');
  });

  it('등록 확인 뒤에만 한 번 JOIN하고 숨긴 상태의 등록 응답은 입장하지 않는다', () => {
    const h = harness();
    h.receive(snapshot({ registered: false }));
    h.session.registerAndJoin();
    h.receive(snapshot());
    h.receive(snapshot());
    expect(h.types()).toEqual(['TOURNAMENT_REGISTER', 'TOURNAMENT_JOIN']);
    h.session.registerAndJoin();
    h.session.setVisible(false);
    h.receive(snapshot());
    expect(h.types().filter(type => type === 'TOURNAMENT_JOIN')).toHaveLength(1);
  });

  it('공식 착수 전송 실패는 잠그지 않고 서버의 5초 시작 시각까지 착수를 막는다', () => {
    const h = harness();
    const game = match({ status: 'playing', startsAt: 15_000 });
    h.receive(snapshot({ status: 'playing', match: game }));
    const move = legalMoves(game.state, DEFAULT_CONFIG)[0]!;
    expect(h.session.playMove(move)).toBe(false);
    h.receive(snapshot({ serverNow: 15_000, status: 'playing', match: game }));
    h.client.send.mockReturnValueOnce(false);
    expect(h.session.playMove(move)).toBe(false);
    expect(h.session.getState().pendingMove).toBe(false);
    expect(h.session.playMove(move)).toBe(true);
    expect(h.session.playMove(move)).toBe(false);
    expect(h.session.getState().pendingMove).toBe(true);
  });

  it('닫힌 연결의 늦은 콜백은 새 루트 세션 상태를 되살리지 않는다', () => {
    const h = harness();
    h.receive(snapshot());
    const old = h.callbacks();
    h.session.detach();
    expect(h.client.close).toHaveBeenCalledTimes(1);
    h.session.attach('e2');
    old.onSnapshot(queued()); old.onStatus('disconnected'); old.onError('old error');
    expect(h.session.getState()).toMatchObject({ snapshot: null, error: '', connection: 'connected' });
    expect(h.createId).not.toHaveBeenCalled();
  });

  it('문서 이벤트를 한 번만 바인딩하고 dispose 후에는 대기 명령을 새로 보내지 않는다', () => {
    const h = harness();
    h.receive(queued());
    const doc = new EventTarget() as Document;
    Object.defineProperty(doc, 'visibilityState', { value: 'visible', writable: true });
    const win = new EventTarget() as Window;
    h.session.bindDocument(doc, win);
    h.session.bindDocument(doc, win);
    win.dispatchEvent(new Event('pagehide'));
    expect(h.client.sendPresence).toHaveBeenCalledWith('background');
    expect(h.types()).not.toContain('TOURNAMENT_PAUSE');
    h.session.dispose();
    const count = h.client.send.mock.calls.length;
    win.dispatchEvent(new Event('pageshow')); win.dispatchEvent(new Event('pagehide'));
    expect(h.client.send).toHaveBeenCalledTimes(count);
  });
});
