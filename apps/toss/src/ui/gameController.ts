import { measureBoardFrame } from '../../app/BoardPresentation';
import type { Coord, GameState, Move, Piece, Player } from '../../../../packages/game-core/src';
import {
  DEFAULT_CONFIG,
  applyMove,
  getResult,
  goalCellsFor,
  initialState,
  legalMoves,
  type GameResult,
  type RuleConfig,
  type WinReason,
} from '../../../../packages/game-core/src';
import { chooseMove, getBotBrain } from '../../../../packages/game-ai/src';
import {
  AI_DIFFICULTY_PRESETS,
  GhostController,
  ghostFromFinishedGame,
  opponentOf,
  resolveHumanSide,
  type AiDifficulty,
  type GhostTape,
  type GameSettings,
  type HumanColorChoice,
  type OpponentMode,
} from '../../../../packages/game-data/src';
import {
  OnlineClient,
  hasIdentity,
  hasTossIdentity,
  storedPlayerId,
  type OnlineMatchReason,
  type OpponentProfile,
  type PlayerProfile,
} from '../net/online';
import type {
  ClientPresence,
  InvitationErrorCode,
  MatchInvitation,
} from '../../../../src/net/invitationProtocol';
import { PRESENCE_REFRESH_MS } from '../../../../src/net/invitationProtocol';
import { TossProfileStore } from '../profile/catalog';
import { loginWithToss } from '../net/tossLogin';
import { exportGameMgn } from '../../../../bot/learning/gameRecord';
import type { CompletedGameEvidence } from '../platform/promotion';
import { MoveSound } from '../platform/moveSound';
import { FIRST_PLAY_TURNS, FirstMoveProgress, firstPlayGuide, humanMoveCount, shouldOfferFirstPlay, type FirstPlayGuide } from './firstPlay';

const PLAYER_KO: Record<Player, string> = { BLACK: '흑', WHITE: '백' };
const DEFAULT_PROFILE_NAME = '나그네';
const REASON_KO: Record<WinReason, string> = {
  goal: '왕이 목적지에 도달',
  capture: '상대 왕을 잡음',
  surround: '상대 왕을 포위',
  'no-moves': '상대가 둘 수 없음',
};

type ForcedResult = { winner: Player; reason: WinReason | 'timeout' | 'forfeit' };
type RawResult = GameResult | ForcedResult;

function localGameId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** 모바일과 동일한 관점 문장 카피 */
export function resultTitleCopy(raw: RawResult, humanSide: Player, quick: boolean): string {
  if (!quick) return `${PLAYER_KO[raw.winner]} 승리`;
  return raw.winner === humanSide ? '승리' : '패배';
}

export function resultSentenceCopy(raw: RawResult, humanSide: Player, quick: boolean): string {
  const won = raw.winner === humanSide;
  switch (raw.reason) {
    case 'forfeit': return won ? '상대가 항복했습니다' : '항복했습니다';
    case 'timeout': return won ? '상대가 시간 안에 두지 못했습니다' : '1분 안에 두지 못했습니다';
    case 'goal': return quick ? (won ? '왕이 목적지에 도착했습니다' : '상대 왕이 목적지에 도착했습니다') : '왕이 목적지에 도착했습니다';
    case 'capture': return quick ? (won ? '상대 왕을 잡았습니다' : '왕이 잡혔습니다') : '왕을 잡아 이겼습니다';
    case 'surround': return quick ? (won ? '상대 왕을 포위했습니다' : '왕이 포위되었습니다') : '왕을 포위해 이겼습니다';
    case 'no-moves': return quick ? (won ? '상대가 둘 수 없었습니다' : '둘 수 있는 수가 없었습니다') : '둘 수 있는 수가 없었습니다';
  }
}

export interface VisibleProfile {
  name: string;
  rating: number;
  wins: number;
  losses: number;
  winRate: number;
}

function sameCoord(a: Coord | null | undefined, b: Coord): boolean {
  return Boolean(a && a.r === b.r && a.c === b.c);
}

function sameMove(a: Move, b: Move | null): boolean {
  if (!b || a.kind !== b.kind) return false;
  if (a.kind === 'PLACE' && b.kind === 'PLACE') return sameCoord(a.to, b.to);
  if (a.kind === 'MOVE' && b.kind === 'MOVE') return sameCoord(a.from, b.from) && sameCoord(a.to, b.to);
  return false;
}

interface TutorialLesson {
  title: string;
  coach: string;
  hintIdle: string;
  hintArmed: string;
  state: () => GameState;
  move: Move;
  showGoals: boolean;
}

function makeTutorialState(
  pieces: Array<[number, number, Player, Piece['type']]>,
  blackHand = 8,
  whiteHand = 8,
): GameState {
  const state = initialState(DEFAULT_CONFIG);
  state.board = Array.from({ length: 9 }, () => Array<Piece | null>(9).fill(null));
  for (const [r, c, player, type] of pieces) state.board[r]![c] = { player, type };
  state.turn = 'BLACK';
  state.guardsInHand = { BLACK: blackHand, WHITE: whiteHand };
  state.history = [];
  state.positionCounts = {};
  return state;
}

/** 모바일 앱과 동일한 5단계 인터랙티브 레슨 */
function tutorialLessons(): TutorialLesson[] {
  return [
    {
      title: '호위를 놓아 볼까요?',
      coach: '흑부터 시작해요.\n검은 왕 바로 위의 파란 칸에\n호위를 놓아 보세요.',
      hintIdle: '파란 칸을 눌러 호위를 놓아 보세요', hintArmed: '파란 칸을 눌러 호위를 놓아 보세요',
      state: () => initialState(DEFAULT_CONFIG), move: { kind: 'PLACE', to: { r: 7, c: 4 } }, showGoals: false,
    },
    {
      title: '왕을 움직여 볼까요?',
      coach: '한 차례에는 한 가지 행동만 해요.\n왕을 먼저 누르고,\n파란 칸으로 옮겨 보세요.',
      hintIdle: '파란 왕을 먼저 눌러 보세요', hintArmed: '파란 칸으로 왕을 옮겨 보세요',
      state: () => { const state = applyMove(initialState(DEFAULT_CONFIG), { kind: 'PLACE', to: { r: 7, c: 4 } }); state.turn = 'BLACK'; return state; },
      move: { kind: 'MOVE', from: { r: 8, c: 4 }, to: { r: 7, c: 3 } }, showGoals: false,
    },
    {
      title: '호위로 잡아 볼까요?',
      coach: '호위는 상하좌우로 움직여요.\n상대 호위가 있는 칸으로 가면\n그 호위를 잡을 수 있어요.',
      hintIdle: '파란 호위를 먼저 눌러 보세요', hintArmed: '흰 호위를 눌러 잡아 보세요',
      state: () => makeTutorialState([[8, 4, 'BLACK', 'KING'], [6, 4, 'BLACK', 'GUARD'], [0, 4, 'WHITE', 'KING'], [5, 4, 'WHITE', 'GUARD']], 7, 7),
      move: { kind: 'MOVE', from: { r: 6, c: 4 }, to: { r: 5, c: 4 } }, showGoals: false,
    },
    {
      title: '왕을 잡으면 끝나요',
      coach: '호위는 목적지에 들어갈 수 없어요.\n단, 그 칸에 있는 상대 왕은 잡을 수 있어요.\n왕을 잡으면 이겨요.',
      hintIdle: '파란 호위를 먼저 눌러 보세요', hintArmed: '흰 왕을 눌러 잡아 보세요',
      state: () => makeTutorialState([[8, 4, 'BLACK', 'KING'], [1, 4, 'BLACK', 'GUARD'], [0, 4, 'WHITE', 'KING']], 7, 8),
      move: { kind: 'MOVE', from: { r: 1, c: 4 }, to: { r: 0, c: 4 } }, showGoals: true,
    },
    {
      title: '목적지로 가 볼까요?',
      coach: '위쪽 가운데, 색이 다른 세 칸이 목적지예요.\n왕을 그중 한 칸으로 옮기면 이겨요.',
      hintIdle: '파란 왕을 먼저 눌러 보세요', hintArmed: '파란 목적지 칸을 눌러 보세요',
      state: () => makeTutorialState([[1, 3, 'BLACK', 'KING'], [0, 4, 'WHITE', 'KING']]),
      move: { kind: 'MOVE', from: { r: 1, c: 3 }, to: { r: 0, c: 3 } }, showGoals: true,
    },
  ];
}

export interface GameSnapshot {
  state: GameState;
  result: GameResult | null;
  settings: GameSettings;
  humanSide: Player;
  onlineSide: Player | null;
  onlineRoomId: string | null;
  onlineStatus: string;
  onlineError: boolean;
  aiThinking: boolean;
  onlineWaiting: boolean;
  /** 서버가 세션을 무효화해 재로그인이 필요한 상태 */
  onlineLoggedOut: boolean;
  pendingInvitation: MatchInvitation | null;
  invitationDirection: 'incoming' | 'outgoing' | null;
  invitationError: InvitationErrorCode | null;
  invitationActionPending: boolean;
  showOnline: boolean;
  showOnlinePending: boolean;
  showOnlineError: boolean;
  onlineMatchKind: 'random' | 'friend' | null;
  onlineOpponent: OpponentProfile | null;
  profile: PlayerProfile | null;
  /** 로컬(고스트) 전적과 온라인 전적을 합산한 표시용 프로필 */
  visibleProfile: VisibleProfile | null;
  rankInfo: { rank: number; totalPlayers: number } | null;
  canUndo: boolean;
  isMyTurn: boolean;
  turnLabel: string;
  resultTitle: string | null;
  resultSentence: string | null;
  ghostNote: string | null;
  ghostFidelity: number;
  toast: string | null;
  tutorialActive: boolean;
  tutorialStep: number;
  tutorialTotal: number;
  tutorialFinished: boolean;
  tutorialTitle: string;
  tutorialCoach: string;
  tutorialHint: string;
  tutorialShowsGoals: boolean;
  /** 빠른 대전 수 제한 시각. 없으면 시계를 숨긴다 */
  moveDeadline: number | null;
  /** 대국 중 내 연결이 끊겨 자동으로 다시 연결하는 중. 이 동안은 착수를 막는다. */
  onlineReconnecting: boolean;
  /** 상대 연결이 끊겨 서버가 자리를 지켜 주는 마감 시각 */
  opponentAwayUntil: number | null;
  /** 방금 끝난 빠른 대전의 점수 변화. 친구 대전·연습에는 없다. */
  resultRatingDelta: number | null;
  /** 끝난 친구 대전의 재대결 진행 상태 */
  rematch: 'idle' | 'waiting' | 'requested' | 'unavailable';
  /** 대국 종료 시 MGN 기보 텍스트 (학습·저장용) */
  lastMgn: string | null;
  needsFirstPlay: boolean;
  firstPlayGuide: FirstPlayGuide | null;
  firstPlayComplete: boolean;
  isFirstPlayPractice: boolean;
  promotionEvidence: CompletedGameEvidence | null;
}

type Listener = () => void;

export class GameController {
  private config: RuleConfig = { ...DEFAULT_CONFIG };
  private settings: GameSettings = { mode: 'ai', humanColor: 'BLACK', aiDifficulty: 'normal' };
  private humanSide: Player = 'BLACK';
  private aiSide: Player = 'WHITE';
  private onlineSide: Player | null = null;
  private onlineBoardReady = false;
  private readonly moveSound = new MoveSound();
  private states: GameState[] = [initialState(this.config)];
  private selected: Coord | null = null;
  private aiThinking = false;
  private onlineWaiting = false;
  private onlineLoggedOut = false;
  private onlineMatchKind: 'random' | 'friend' | null = null;
  private onlineOpponent: OpponentProfile | null = null;
  private profile: PlayerProfile | null = null;
  private pendingInvitation: MatchInvitation | null = null;
  private invitationDirection: 'incoming' | 'outgoing' | null = null;
  private invitationError: InvitationErrorCode | null = null;
  private invitationActionPending = false;
  private invitationActionId: string | null = null;
  private readonly settledInvitationIds = new Set<string>();
  private awaitingInvitedMatch = false;
  private invitedMatchPrepared = false;
  private rejectNextInvitedMatch = false;
  private ignoreNextRoomState = false;
  private ignoreNextRoomStatus = false;
  private showOnline = true;
  private showOnlinePending = false;
  private showOnlineError = false;
  private activePlay = false;
  private presenceHeartbeatTimer: number | null = null;
  private readonly firstMoveProgress = new FirstMoveProgress(storedPlayerId());
  private initialSession: Promise<void> | null = null;
  private loginAttempt: Promise<boolean> | null = null;
  private destroyed = false;
  private firstPlayPractice = false;
  private firstPlayGuided = false;
  private gameId = localGameId();
  private serverResultConfirmed = false;
  private onlineStatus = '';
  private onlineError = false;
  private listeners = new Set<Listener>();
  private boardEl: HTMLElement | null = null;
  private boardCells: HTMLButtonElement[] = [];
  private boardMoveTargets = new Map<string, Move>();
  private boardPlaceTargets = new Map<string, Move>();
  private snapshot: GameSnapshot;
  private learningRecorded = false;
  private aiTurnId = 0;
  private quickGhost: GhostController | null = null;
  private quickTape: GhostTape | null = null;
  private quickRecorded = false;
  private ghostNote: string | null = null;
  private ghostFidelity = 1;
  private moveDeadline: number | null = null;
  /** 서버가 시계를 관리하면 시간패도 서버가 판정한다. 구버전 서버에서는 기존 로컬 시계를 쓴다. */
  private serverClock = false;
  private onlineReconnecting = false;
  private opponentAwayUntil: number | null = null;
  /** 이번 빠른 대전을 시작할 때의 공식 점수 */
  private ratingAtMatchStart: number | null = null;
  private resultRatingDelta: number | null = null;
  private rematch: 'idle' | 'waiting' | 'requested' | 'unavailable' = 'idle';
  private moveClockTimer: number | null = null;
  private moveClockToken = 0;
  private forcedResult: ForcedResult | null = null;
  /** 매칭 흐름 재진입 시 오래된 MATCH_FOUND·타임아웃을 무시하기 위한 세대 번호 */
  private matchGeneration = 0;
  private pendingActionGen = -1;
  private toastText: string | null = null;
  private toastTimer: number | null = null;
  private readonly profiles = new TossProfileStore();
  private readonly lessons = tutorialLessons();
  private tutActive = false;
  private tutIndex = 0;
  private tutFinished = false;
  private tutSelected: Coord | null = null;
  private tutAllowed: Move | null = null;
  private tutTitle = '';
  private tutCoach = '';
  private tutHint = '';
  private tutShowsGoals = false;

  private online = new OnlineClient({
    onState: (state, turnTimeLeftMs) => {
      if (this.ignoreNextRoomState) {
        this.ignoreNextRoomState = false;
        return;
      }
      if (turnTimeLeftMs !== undefined) this.serverClock = true;
      const previous = this.current();
      const hasNewMove = this.isOnlineMode() && this.onlineSide !== null && this.onlineBoardReady
        && state.history.length === previous.history.length + 1
        && previous.history.every((move, index) => sameMove(move, state.history[index]!));
      this.onlineBoardReady = true;
      this.states = [state];
      if (hasNewMove) this.moveSound.play();
      if (this.onlineSide && humanMoveCount(state.history.length, this.onlineSide) > 0) {
        this.firstMoveProgress.recordMove();
      }
      this.selected = null;
      this.onlineWaiting = false;
      this.syncOnlineMoveClock(state, this.onlineSide, turnTimeLeftMs);
      this.notify();
    },
    onJoined: (roomId, side) => {
      this.onlineBoardReady = false;
      this.onlineMatchKind = 'friend';
      this.onlineOpponent = null;
      this.onlineSide = side;
      this.onlineWaiting = side === 'BLACK';
      this.onlineStatus = `입장 코드: ${roomId}`;
      this.onlineError = false;
      this.notify();
    },
    onMatchFound: (_roomId, side, opponent, matchKind) => {
      if (matchKind === 'friend' && this.rejectNextInvitedMatch) {
        this.rejectNextInvitedMatch = false;
        this.ignoreNextRoomState = true;
        this.ignoreNextRoomStatus = true;
        this.online.disconnect();
        return;
      }
      if (matchKind === 'friend' && this.isActuallyBusy()) {
        // A late invitation match must never replace an active local/AI/tournament game.
        this.ignoreNextRoomState = true;
        this.ignoreNextRoomStatus = true;
        this.online.disconnect();
        return;
      }
      if (this.awaitingInvitedMatch && matchKind !== 'friend') return;
      const invitationMatch = this.awaitingInvitedMatch || this.pendingInvitation !== null;
      if (matchKind === 'friend' && invitationMatch && !this.invitedMatchPrepared) this.prepareInvitedFriendMatch();
      else if (matchKind === 'friend' && !invitationMatch && this.onlineMatchKind !== 'friend') this.prepareInvitedFriendMatch();
      if (matchKind === 'friend') {
        if (this.pendingInvitation) this.rememberSettledInvitation(this.pendingInvitation.id);
        this.pendingInvitation = null;
        this.invitationDirection = null;
        this.invitationError = null;
        this.invitationActionPending = false;
        this.invitationActionId = null;
        this.invitedMatchPrepared = false;
      }
      if (matchKind !== 'friend' && this.pendingActionGen !== this.matchGeneration && this.onlineMatchKind !== 'friend') return;
      if (matchKind === 'friend' && this.onlineMatchKind === 'friend' && this.isGameOver()) {
        // 재대결: 끝난 판을 치우고 서버가 연 새 판(흑백 교대)으로 시작한다.
        this.beginRound();
        this.states = [initialState(this.config)];
        this.selected = null;
      }
      this.rematch = 'idle';
      this.resultRatingDelta = null;
      this.ratingAtMatchStart = matchKind !== 'friend' && this.onlineMatchKind !== 'friend' ? this.profile?.rating ?? null : null;
      this.onlineBoardReady = false;
      this.pendingActionGen = -1;
      this.onlineSide = side;
      this.onlineWaiting = false;
      this.humanSide = side;
      this.onlineMatchKind = matchKind === 'friend' || this.onlineMatchKind === 'friend' ? 'friend' : 'random';
      this.onlineOpponent = opponent;
      this.awaitingInvitedMatch = false;
      this.onlineReconnecting = false;
      this.opponentAwayUntil = null;
      this.onlineStatus = `대국 상대: ${opponent.name}`;
      this.onlineError = false;
      this.syncOnlineMoveClock(this.current(), side);
      this.notify();
    },
    onMatchResult: (winner, reason) => {
      this.serverResultConfirmed = true;
      const reasonLabel: Record<OnlineMatchReason, string> = {
        ...REASON_KO,
        forfeit: '상대가 대국을 떠남',
        timeout: '시간 초과',
      };
      const rating = this.profile?.rating;
      this.resultRatingDelta = this.ratingAtMatchStart !== null && typeof rating === 'number' ? rating - this.ratingAtMatchStart : null;
      this.ratingAtMatchStart = null;
      this.onlineReconnecting = false;
      this.opponentAwayUntil = null;
      this.onlineStatus = `${PLAYER_KO[winner]} 승리 (${reasonLabel[reason]})`;
      this.onlineError = false;
      this.onlineWaiting = false;
      // 서버 판정을 결과 스냅샷에도 반영해야 forfeit를 포함한 모든 정상 종료가
      // 결과 화면·광고 등 공통 종료 흐름을 탄다.
      this.forcedResult = { winner, reason };
      // 서버 판정이 확정됐으니 내 차례 시계 타이머가 덮어쓰지 않게 끊는다
      this.clearMoveClock();
      this.notify();
    },
    onProfile: (profile) => {
      this.profile = profile;
      if (typeof profile.showOnline === 'boolean') this.showOnline = profile.showOnline;
      this.firstMoveProgress.syncProfile(profile.playerId, profile.hasPlayedMove);
      this.reportLocalFirstMove();
      this.onlineLoggedOut = false;
      try {
        const onlineProfile = this.profiles.mergeOnlineProfile(profile);
        // 서버 닉네임을 로컬 기본값에 한 번만 반영한다
        if (this.profiles.profile().name === DEFAULT_PROFILE_NAME && profile.name !== DEFAULT_PROFILE_NAME) {
          this.profiles.updateName(profile.name);
        }
        if (!profile.legacyMigrationComplete && this.online.connected) {
          const local = this.profiles.profile();
          const wins = local.wins + onlineProfile.wins;
          const losses = local.losses + onlineProfile.losses;
          void this.online.migrateLegacyProfile({
            name: local.name,
            wins,
            losses,
            rating: Math.max(100, local.rating + onlineProfile.rating - 1200),
          });
        }
      } catch {
        /* 병합 실패가 세션을 막지 않도록 한다 */
      }
      this.notify();
    },
    onOpponentLeft: () => {
      const hadGame = this.onlineSide !== null && !this.isGameOver();
      this.onlineWaiting = false;
      this.onlineStatus = '상대가 나갔습니다';
      this.clearMoveClock();
      if (hadGame) this.showToast('상대가 대국을 떠났어요');
      this.notify();
    },
    onConnectionLost: () => {
      if (!this.isOnlineMode() || this.isGameOver()) return;
      this.onlineReconnecting = true;
      this.selected = null;
      this.notify();
    },
    onResumed: (match) => {
      if (!this.isOnlineMode()) return;
      this.onlineReconnecting = false;
      this.onlineSide = match.side;
      this.humanSide = match.side;
      if (match.opponent) this.onlineOpponent = match.opponent;
      this.onlineBoardReady = true;
      this.states = [match.state];
      this.selected = null;
      this.onlineWaiting = false;
      this.onlineStatus = '';
      this.onlineError = false;
      this.syncOnlineMoveClock(match.state, match.side, match.turnTimeLeftMs);
      this.notify();
    },
    onResumeFailed: (result) => {
      this.onlineReconnecting = false;
      this.opponentAwayUntil = null;
      if (!this.isOnlineMode() || this.isGameOver()) { this.notify(); return; }
      if (result) {
        this.serverResultConfirmed = true;
        this.forcedResult = { winner: result.winner, reason: result.reason };
        this.clearMoveClock();
        this.notify();
        return;
      }
      this.reset();
      this.onlineStatus = '다시 연결하지 못해 대국을 종료했어요';
      this.onlineError = true;
      this.notify();
    },
    onOpponentDisconnected: (graceMs) => {
      if (!this.isOnlineMode() || this.isGameOver()) return;
      this.opponentAwayUntil = Date.now() + graceMs;
      this.notify();
    },
    onOpponentReconnected: () => {
      this.opponentAwayUntil = null;
      this.notify();
    },
    onRematchRequested: () => {
      if (this.rematch !== 'idle') return;
      this.rematch = 'requested';
      this.notify();
    },
    onRematchUnavailable: () => {
      if (this.rematch === 'unavailable') return;
      this.rematch = 'unavailable';
      this.showToast('친구가 나가 재대결할 수 없어요');
      this.notify();
    },
    onMatchmakingTimeout: () => this.fallbackRandomMatch(),
    onError: (msg) => {
      if (this.isGameOver()) return; // 종료 후 늦게 도착하는 오류는 결과 화면을 망치지 않는다
      this.onlineStatus = msg;
      this.onlineError = true;
      this.notify();
    },
    onLoggedOut: (msg) => {
      if (!this.isGameOver()) {
        this.onlineStatus = msg;
        this.onlineError = true;
      }
      this.onlineLoggedOut = true;
      this.notify();
    },
    onStatus: (msg) => {
      if (this.ignoreNextRoomStatus) {
        this.ignoreNextRoomStatus = false;
        return;
      }
      this.onlineStatus = msg;
      this.onlineError = false;
      this.notify();
    },
    onInvitation: (invitation, direction) => {
      if (this.settledInvitationIds.has(invitation.id)) return;
      if (this.pendingInvitation) return;
      if (direction === 'incoming' && (this.isActuallyBusy() || this.awaitingInvitedMatch || !this.isDocumentVisible())) {
        this.rememberSettledInvitation(invitation.id);
        if (this.online.connected) void this.online.respondInvitation(invitation.id, false).catch(() => {});
        return;
      }
      this.pendingInvitation = invitation;
      this.invitationDirection = direction;
      this.invitationError = null;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.notify();
    },
    onInvitationClosed: (invitationId, reason) => {
      this.rememberSettledInvitation(invitationId);
      if (this.pendingInvitation?.id !== invitationId) return;
      this.pendingInvitation = null;
      this.invitationDirection = null;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.invitationError = null;
      if (reason === 'accepted') {
        if (this.isActuallyBusy() || !this.isDocumentVisible()) {
          this.awaitingInvitedMatch = false;
          this.rejectNextInvitedMatch = true;
        } else this.prepareInvitedFriendMatch(true);
      }
      else this.awaitingInvitedMatch = false;
      this.notify();
    },
    onInvitationError: (code, invitationId) => {
      if (invitationId && invitationId !== this.pendingInvitation?.id) return;
      this.invitationError = code;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      if (code === 'BUSY' || code === 'UNAVAILABLE' || code === 'NOT_FOUND' || code === 'INVALID_REQUEST') {
        this.awaitingInvitedMatch = false;
      }
      if (code === 'SAVE_FAILED') {
        this.showOnlinePending = false;
        this.showOnlineError = true;
      }
      this.notify();
    },
    onOnlineVisibility: (showOnline) => {
      this.showOnline = showOnline;
      this.showOnlinePending = false;
      this.showOnlineError = false;
      this.notify();
    },
    onDisconnected: () => {
      if (this.pendingInvitation) this.rememberSettledInvitation(this.pendingInvitation.id);
      this.pendingInvitation = null;
      this.invitationDirection = null;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.awaitingInvitedMatch = false;
      this.invitedMatchPrepared = false;
      this.rejectNextInvitedMatch = false;
      if (this.showOnlinePending) {
        this.showOnlinePending = false;
        this.showOnlineError = true;
      }
      this.notify();
    },
  });

  constructor() {
    this.profiles.hydrate();
    this.snapshot = this.buildSnapshot();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', this.onPageHide);
      window.addEventListener('pageshow', this.onPageShow);
    }
  }

  /** Foreground idle state and interrupted-game recovery follow the document lifecycle. */
  private onVisibilityChange = () => {
    const visible = document.visibilityState === 'visible';
    this.online.setDocumentVisible?.(visible);
    if (visible) this.startPresenceHeartbeat();
    else this.stopPresenceHeartbeat();
    this.refreshPresence();
    if (!visible) return;
    if (this.isOnlineMode() && this.onlineSide !== null && !this.isGameOver()) void this.online.checkConnection();
    else if (hasIdentity()) void this.connectForPresence();
  };

  private onPageHide = () => {
    this.online.setDocumentVisible?.(false);
    this.stopPresenceHeartbeat();
    this.refreshPresence(true);
  };
  private onPageShow = () => {
    const visible = typeof document !== 'undefined' && document.visibilityState === 'visible';
    this.online.setDocumentVisible?.(visible);
    if (visible) this.startPresenceHeartbeat();
    else this.stopPresenceHeartbeat();
    this.refreshPresence(!visible);
    if (visible && this.isOnlineMode() && this.onlineSide !== null && !this.isGameOver()) void this.online.checkConnection();
    else if (visible && hasIdentity()) void this.connectForPresence();
  };

  private startPresenceHeartbeat() {
    if (this.presenceHeartbeatTimer !== null || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    this.presenceHeartbeatTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') {
        this.stopPresenceHeartbeat();
        this.online.setDocumentVisible?.(false);
        this.refreshPresence(true);
        return;
      }
      if (!this.online.connected && hasIdentity()) void this.connectForPresence();
      this.refreshPresence(false);
    }, PRESENCE_REFRESH_MS);
  }

  private stopPresenceHeartbeat() {
    if (this.presenceHeartbeatTimer === null) return;
    window.clearInterval(this.presenceHeartbeatTimer);
    this.presenceHeartbeatTimer = null;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  attachBoard(el: HTMLElement) {
    if (this.boardEl !== el) this.detachBoard();
    this.boardEl = el;
    this.renderBoard();
  }

  /** 게임 화면을 떠나면 보드 DOM 참조를 끊어 분리된 노드에 그리지 않는다 */
  detachBoard() {
    if (this.boardEl) {
      this.boardEl.innerHTML = '';
      this.boardEl = null;
    }
    this.boardCells = [];
    this.boardMoveTargets.clear();
    this.boardPlaceTargets.clear();
  }

  /** 보드 DOM은 유지하고 크기만 다시 그린다 */
  refreshBoardLayout() {
    if (this.boardEl) this.renderBoard();
  }

  getSnapshot(): GameSnapshot {
    return this.snapshot;
  }

  private buildSnapshot(): GameSnapshot {
    const state = this.current();
    const rawResult: RawResult | null = this.forcedResult ?? getResult(state, this.config);
    const ownMoves = humanMoveCount(state.history.length, this.onlineSide ?? this.humanSide);
    const quick = this.isQuickMatch();
    let turnLabel = `${PLAYER_KO[state.turn]} 차례`;
    if (this.tutActive) turnLabel = '튜토리얼';
    else if (this.aiThinking) {
      if (this.quickGhost) {
        turnLabel += '\n상대가 생각 중…';
      } else {
        const difficulty = AI_DIFFICULTY_PRESETS[this.settings.aiDifficulty].label;
        turnLabel += `\n컴퓨터(${difficulty}) 생각 중…`;
      }
    }
    else if (this.isOnlineMode() && this.onlineWaiting) turnLabel += '\n상대 대기 중…';
    else if (this.isOnlineMode() && this.onlineSide && !this.isMyTurn(state)) turnLabel += '\n상대 차례';

    // MGN 기보와 스냅샷 결과는 core 이유만 담는다 (timeout/forfeit는 표시 계열로 변환)
    let lastMgn: string | null = null;
    const coreResult: GameResult | null = !rawResult
      ? null
      : {
          winner: rawResult.winner,
          reason:
            rawResult.reason === 'timeout' || rawResult.reason === 'forfeit'
              ? 'no-moves'
              : rawResult.reason,
        };
    if (coreResult && !this.tutActive) {
      lastMgn = exportGameMgn({
        state,
        result: coreResult,
        config: this.config,
        settings: this.settings,
        humanSide: this.humanSide,
      }).mgn;
    }

    const local = this.profiles.profile();
    const onlineMerged = this.profiles.onlineProfile();
    const official = onlineMerged?.legacyMigrationComplete ? onlineMerged : null;
    const wins = official?.wins ?? local.wins + (onlineMerged?.wins ?? 0);
    const losses = official?.losses ?? local.losses + (onlineMerged?.losses ?? 0);
    const games = wins + losses;
    const visibleProfile: VisibleProfile = {
      name: official?.name ?? local.name,
      rating: official?.rating ?? Math.max(100, local.rating + (onlineMerged?.rating ?? 1200) - 1200),
      wins,
      losses,
      winRate: games ? Math.round((wins / games) * 100) : 0,
    };

    return {
      state,
      result: coreResult,
      settings: { ...this.settings },
      humanSide: this.humanSide,
      onlineSide: this.onlineSide,
      onlineRoomId: this.online.currentRoomId,
      onlineStatus: this.onlineStatus,
      onlineError: this.onlineError,
      aiThinking: this.aiThinking,
      onlineWaiting: this.onlineWaiting,
      onlineLoggedOut: this.onlineLoggedOut,
      pendingInvitation: this.pendingInvitation,
      invitationDirection: this.invitationDirection,
      invitationError: this.invitationError,
      invitationActionPending: this.invitationActionPending,
      showOnline: this.showOnline,
      showOnlinePending: this.showOnlinePending,
      showOnlineError: this.showOnlineError,
      onlineMatchKind: this.onlineMatchKind,
      onlineOpponent: this.onlineOpponent,
      profile: this.profile,
      visibleProfile,
      rankInfo: this.profile
        ? { rank: this.profile.rank, totalPlayers: this.profile.totalPlayers }
        : null,
      canUndo: this.canUndo(),
      isMyTurn: this.isMyTurn(state),
      turnLabel,
      resultTitle: rawResult && !this.tutActive ? resultTitleCopy(rawResult, this.humanSide, quick) : null,
      resultSentence: rawResult && !this.tutActive ? resultSentenceCopy(rawResult, this.humanSide, quick) : null,
      ghostNote: this.quickGhost ? this.ghostNote : null,
      ghostFidelity: this.quickGhost ? this.ghostFidelity : 1,
      toast: this.toastText,
      tutorialActive: this.tutActive,
      tutorialStep: this.tutIndex + 1,
      tutorialTotal: this.lessons.length,
      tutorialFinished: this.tutFinished,
      tutorialTitle: this.tutTitle,
      tutorialCoach: this.tutCoach,
      tutorialHint: this.tutHint,
      tutorialShowsGoals: this.tutShowsGoals,
      moveDeadline: quick ? this.moveDeadline : null,
      onlineReconnecting: this.onlineReconnecting && this.onlineSide !== null && !this.isGameOver(),
      resultRatingDelta: this.isGameOver() ? this.resultRatingDelta : null,
      rematch: this.rematch,
      opponentAwayUntil: this.onlineSide !== null && !this.isGameOver() ? this.opponentAwayUntil : null,
      lastMgn,
      needsFirstPlay: shouldOfferFirstPlay(this.profile, hasIdentity(), this.firstMoveProgress.hasPlayedMove),
      firstPlayGuide: this.firstPlayGuided ? firstPlayGuide(state, this.config, ownMoves, this.selected) : null,
      firstPlayComplete: this.firstPlayGuided && ownMoves >= FIRST_PLAY_TURNS,
      isFirstPlayPractice: this.firstPlayPractice,
      promotionEvidence: rawResult && !this.tutActive ? {
        gameId: this.gameId,
        reason: rawResult.reason,
        humanMoveCount: ownMoves,
        isPractice: this.firstPlayPractice,
        // Friend games finish through a validated server STATE, without MATCH_RESULT.
        confirmed: this.isOnlineMode() && this.onlineMatchKind !== 'friend'
          ? this.serverResultConfirmed
          : Boolean(getResult(state, this.config)),
      } : null,
    };
  }

  setMode(mode: OpponentMode) {
    if (this.settings.mode === mode && !this.tutActive) return;
    this.recordQuickResultIfEnded();
    this.cancelAiTurn();
    this.clearMoveClock();
    this.matchGeneration += 1;
    this.pendingActionGen = -1;
    this.forcedResult = null;
    this.quickGhost = null;
    this.quickTape = null;
    this.quickRecorded = false;
    this.ghostNote = null;
    this.ghostFidelity = 1;
    this.tutActive = false;
    this.tutFinished = false;
    this.tutAllowed = null;
    this.tutSelected = null;
    this.settings.mode = mode;
    this.firstPlayPractice = false;
    this.firstPlayGuided = false;
    if (this.isOnlineMode()) {
      this.online.disconnect();
      this.onlineSide = null;
      this.onlineMatchKind = null;
      this.onlineOpponent = null;
      this.onlineStatus = '';
      this.onlineError = false;
    } else {
      // Keep the authenticated presence socket when entering online mode from the home
      // screen. Leaving online mode still closes it; the shell reconnects with this identity.
      if (mode !== 'online') this.online.disconnect();
      this.onlineSide = null;
      this.onlineMatchKind = null;
      this.onlineOpponent = null;
      this.newGame();
    }
    this.notify();
  }

  setHumanColor(color: HumanColorChoice) {
    if (this.settings.humanColor === color) return;
    this.settings.humanColor = color;
    if (this.isAiMode()) this.newGame();
    else {
      this.applySidesFromSettings();
      this.notify();
    }
  }

  setAiDifficulty(difficulty: AiDifficulty) {
    if (this.settings.aiDifficulty === difficulty) return;
    this.settings.aiDifficulty = difficulty;
    if (this.isAiMode()) this.newGame();
    else this.notify();
  }

  undo() {
    if (this.aiThinking || !this.canUndo()) return;
    this.states.pop();
    if (this.isAiMode() && this.states.length > 1 && this.current().turn !== this.humanSide) {
      this.states.pop();
    }
    this.selected = null;
    this.notify();
  }

  reset() {
    if (this.aiThinking) return;
    this.clearMoveClock();
    this.forcedResult = null;
    if (this.isOnlineMode()) {
      this.cancelAiTurn();
      this.online.disconnect();
      this.onlineSide = null;
      this.onlineMatchKind = null;
      this.onlineOpponent = null;
      this.onlineStatus = '대전이 종료됐어요';
      this.onlineError = false;
      this.states = [initialState(this.config)];
      this.selected = null;
      this.notify();
      return;
    }
    this.newGame();
  }

  /** 끝난 친구 대전을 같은 친구와 다시 둔다. 두 사람이 모두 누르면 흑백을 바꿔 시작한다. */
  requestRematch() {
    if (this.rematch === 'waiting' || this.rematch === 'unavailable') return;
    if (this.online.requestRematch()) this.rematch = 'waiting';
    else {
      this.rematch = 'unavailable';
      this.showToast('친구가 나가 재대결할 수 없어요');
    }
    this.notify();
  }

  async createRoom() {
    if (!this.isOnlineMode()) this.setMode('online');
    this.onlineMatchKind = 'friend';
    this.beginRound();
    this.onlineOpponent = null;
    this.onlineSide = null;
    this.onlineWaiting = true;
    this.onlineStatus = '입장코드를 만드는 중…';
    this.onlineError = false;
    this.states = [initialState(this.config)];
    this.selected = null;
    this.notify();
    try {
      await this.online.createRoom();
    } catch {
      /* onError */
    }
  }

  async joinRoom(code: string) {
    const roomId = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomId)) {
      this.showToast('6자리 입장코드를 입력해 주세요');
      return;
    }
    if (!this.isOnlineMode()) this.setMode('online');
    this.beginRound();
    this.matchGeneration += 1;
    this.pendingActionGen = this.matchGeneration;
    this.onlineMatchKind = 'friend';
    this.onlineOpponent = null;
    this.onlineSide = null;
    this.onlineWaiting = true;
    this.onlineStatus = '입장코드를 확인하는 중…';
    this.onlineError = false;
    this.states = [initialState(this.config)];
    this.selected = null;
    this.notify();
    try {
      await this.online.joinRoom(roomId);
    } catch {
      /* onError */
    }
  }

  async startRandomMatch() {
    if (!this.isOnlineMode()) this.setMode('online');
    this.beginRound();
    this.matchGeneration += 1;
    this.pendingActionGen = this.matchGeneration;
    this.onlineMatchKind = 'random';
    this.onlineOpponent = null;
    this.onlineSide = null;
    this.onlineWaiting = true;
    this.onlineStatus = '랜덤 상대를 찾는 중…';
    this.onlineError = false;
    this.states = [initialState(this.config)];
    this.selected = null;
    this.notify();
    try {
      await this.online.startMatchmaking();
    } catch {
      this.fallbackRandomMatch();
    }
  }

  private fallbackRandomMatch() {
    if (this.pendingActionGen !== this.matchGeneration) return;
    if (this.onlineMatchKind !== 'random' || !this.onlineWaiting) return;
    this.onlineStatus = '상대를 연결하는 중…';
    this.onlineError = false;
    this.notify();
    const generation = this.matchGeneration;
    void this.online.startBotMatch().catch(() => {
      if (generation !== this.matchGeneration) return;
      this.pendingActionGen = -1;
      this.onlineWaiting = false;
      this.onlineStatus = '온라인 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';
      this.onlineError = true;
      this.notify();
    });
  }

  cancelRandomMatch() {
    this.matchGeneration += 1;
    this.pendingActionGen = -1;
    this.online.cancelMatchmaking();
    this.onlineWaiting = false;
    this.onlineStatus = '랜덤 매칭을 취소했어요';
    this.notify();
  }

  /** 입장코드(친구) 방 대기를 취소하고 방을 닫는다 */
  cancelFriendRoom() {
    this.matchGeneration += 1;
    this.pendingActionGen = -1;
    this.online.disconnect();
    this.onlineSide = null;
    this.onlineMatchKind = null;
    this.onlineOpponent = null;
    this.onlineWaiting = false;
    this.onlineStatus = '친구 대전을 취소했어요';
    this.onlineError = false;
    this.notify();
  }

  /** 로컬에 온라인 identity(로그인 세션)가 저장돼 있는지 */
  hasOnlineIdentity(): boolean {
    return hasIdentity();
  }

  /** 토스 로그인으로 발급된 세션인지 (앱인토스 랜덤 대전용) */
  hasTossIdentity(): boolean {
    return hasTossIdentity();
  }

  /** Keep the authenticated home socket available for invitations after leaving a match. */
  async connectForPresence() {
    if (this.destroyed || this.onlineLoggedOut || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
    this.refreshPresence();
    try { await this.online.connect(); } catch { /* Home presence is best-effort. */ }
  }

  setActivePlay(active: boolean) {
    if (this.activePlay === active) return;
    this.activePlay = active;
    this.refreshPresence();
  }

  sendInvitation(playerId: string) {
    const ownPlayerId = this.profile?.playerId ?? storedPlayerId();
    if (!playerId || playerId === ownPlayerId) {
      this.invitationError = 'SELF_INVITE';
      this.notify();
      return;
    }
    if (!this.isDocumentVisible()) {
      this.invitationError = 'UNAVAILABLE';
      this.notify();
      return;
    }
    if (this.isActuallyBusy()) {
      this.invitationError = 'BUSY';
      this.notify();
      return;
    }
    if (this.pendingInvitation || this.invitationActionPending) {
      this.invitationError = 'PENDING';
      this.notify();
      return;
    }
    this.invitationError = null;
    this.invitationActionPending = true;
    this.invitationActionId = `send:${playerId}`;
    this.notify();
    void this.online.sendInvitation(playerId).catch(() => {
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.invitationError = 'UNAVAILABLE';
      this.notify();
    });
  }

  respondToInvitation(invitationId: string, accept: boolean) {
    if (this.pendingInvitation?.id !== invitationId) return;
    if (accept && (!this.isDocumentVisible() || this.isActuallyBusy())) {
      this.invitationError = this.isDocumentVisible() ? 'BUSY' : 'UNAVAILABLE';
      if (this.online.connected) {
        this.invitationActionPending = true;
        this.invitationActionId = invitationId;
        this.notify();
        void this.online.respondInvitation(invitationId, false).catch(() => {
          if (this.invitationActionId !== invitationId) return;
          this.invitationActionPending = false;
          this.invitationActionId = null;
          this.notify();
        });
      } else this.notify();
      return;
    }
    this.invitationError = null;
    this.invitationActionPending = true;
    this.invitationActionId = invitationId;
    if (accept) this.awaitingInvitedMatch = true;
    this.notify();
    void this.online.respondInvitation(invitationId, accept).catch(() => {
      if (this.invitationActionId !== invitationId) return;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.awaitingInvitedMatch = false;
      this.invitationError = 'UNAVAILABLE';
      this.notify();
    });
  }

  cancelInvitation(invitationId: string) {
    this.invitationError = null;
    this.invitationActionPending = true;
    this.invitationActionId = invitationId;
    this.notify();
    void this.online.cancelInvitation(invitationId).catch(() => {
      if (this.invitationActionId !== invitationId) return;
      this.invitationActionPending = false;
      this.invitationActionId = null;
      this.invitationError = 'UNAVAILABLE';
      this.notify();
    });
  }

  setOnlineVisibility(showOnline: boolean) {
    if (this.showOnlinePending || this.showOnline === showOnline) return;
    this.showOnlinePending = true;
    this.showOnlineError = false;
    this.invitationError = null;
    this.notify();
    void this.online.setOnlineVisibility(showOnline).catch(() => {
      if (!this.showOnlinePending) return;
      this.showOnlinePending = false;
      this.showOnlineError = true;
      this.invitationError = 'SAVE_FAILED';
      this.notify();
    });
  }

  private refreshPresence(hiddenOverride?: boolean) {
    if (this.onlineLoggedOut) return;
    const hidden = hiddenOverride ?? (typeof document !== 'undefined' && document.visibilityState !== 'visible');
    const presence: ClientPresence = hidden ? 'background' : this.activePlay ? 'playing' : 'idle';
    this.online.updatePresence?.(presence);
  }

  private isDocumentVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  }

  /** The App shell feeds real screen state; queueing alone remains eligible for invitations. */
  private isActuallyBusy(): boolean {
    return this.activePlay || (this.isOnlineMode()
      && this.onlineSide !== null
      && this.onlineOpponent !== null
      && !this.onlineWaiting
      && !this.isGameOver());
  }

  private prepareInvitedFriendMatch(waitForServerMatch = false) {
    this.awaitingInvitedMatch = waitForServerMatch;
    this.invitedMatchPrepared = waitForServerMatch;
    if (waitForServerMatch) this.online.prepareAcceptedInvitationMatch();
    this.recordQuickResultIfEnded();
    this.cancelAiTurn();
    this.clearMoveClock();
    this.matchGeneration += 1;
    this.pendingActionGen = this.matchGeneration;
    this.settings.mode = 'online';
    this.onlineMatchKind = 'friend';
    this.onlineOpponent = null;
    this.onlineSide = null;
    this.onlineWaiting = true;
    this.onlineStatus = '';
    this.onlineError = false;
    this.onlineBoardReady = false;
    this.quickGhost = null;
    this.quickTape = null;
    this.quickRecorded = false;
    this.ghostNote = null;
    this.ghostFidelity = 1;
    this.forcedResult = null;
    this.rematch = 'idle';
    this.beginRound();
    this.states = [initialState(this.config)];
    this.selected = null;
  }

  private rememberSettledInvitation(invitationId: string) {
    this.settledInvitationIds.add(invitationId);
    if (this.settledInvitationIds.size > 64) {
      const oldest = this.settledInvitationIds.values().next().value as string | undefined;
      if (oldest) this.settledInvitationIds.delete(oldest);
    }
  }

  async refreshProfile() {
    try {
      await this.online.getProfile();
    } catch {
      /* 연결 오류는 온라인 상태 메시지로 표시 */
    }
  }

  async updateProfileName(name: string) {
    try {
      await this.online.updateProfile(name);
    } catch {
      /* 연결 오류는 온라인 상태 메시지로 표시 */
    }
  }

  /** 닉네임을 기기에 먼저 저장하고 접속 중이면 서버에도 반영한다 */
  saveName(name: string): boolean {
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 12) {
      this.showToast('닉네임은 2~12자로 적어 주세요');
      return false;
    }
    try {
      this.profiles.updateName(trimmed);
    } catch {
      this.showToast('닉네임을 저장하지 못했어요');
      return false;
    }
    if (this.online.connected) void this.online.updateProfile(trimmed).catch(() => {});
    this.notify();
    this.showToast('닉네임을 저장했어요');
    return true;
  }

  showToast(message: string) {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastText = message;
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      this.toastText = null;
      this.notify();
    }, 2200);
    this.notify();
  }

  private isGameOver(): boolean {
    return Boolean(this.forcedResult || getResult(this.current(), this.config));
  }

  /** 끝난 빠른 대전(고스트 폴백)을 기기 전적과 방어 테이프에 기록한다 */
  private recordQuickResultIfEnded() {
    if (this.quickRecorded || !this.quickGhost) return;
    const state = this.current();
    const raw = this.forcedResult ?? getResult(state, this.config);
    if (!raw) return;
    this.quickRecorded = true;
    try {
      const coreResult: GameResult = {
        winner: raw.winner,
        reason:
          raw.reason === 'timeout' || raw.reason === 'forfeit' ? 'no-moves' : raw.reason,
      };
      const card = this.profiles.profile();
      const tape = ghostFromFinishedGame(
        state,
        coreResult,
        card.name,
        card.rating,
        this.humanSide,
        'local',
        '빠른 대전에서 남긴 기보',
      );
      this.profiles.recordMatch(raw.winner === this.humanSide, this.quickTape?.ownerRating ?? tape.ownerRating, tape);
    } catch {
      /* 전적 저장 실패가 종료 흐름을 막지 않도록 한다 */
    }
  }

  /** 빠른 대전(랜덤 온라인·고스트 폴백)에서 항복한다 */
  resign() {
    if (this.isGameOver()) return;
    const onlineRandom = this.isOnlineMode() && this.onlineMatchKind === 'random' && this.onlineSide !== null;
    if (!onlineRandom && !this.quickGhost) return;
    if (onlineRandom) {
      try {
        this.online.sendResign();
      } catch {
        /* 연결이 끊긴 경우 서버 판정 없이 로컬 패배로 마친다 */
      }
      this.clearMoveClock();
    }
    this.finishAsLoss('forfeit');
  }

  init(options?: { fetchProfile?: boolean }) {
    this.destroyed = false;
    this.moveSound.prepare();
    this.applySidesFromSettings();
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
    this.online.setDocumentVisible?.(visible);
    if (visible) this.startPresenceHeartbeat();
    else this.stopPresenceHeartbeat();
    this.refreshPresence(!visible);
    this.notify();
    this.maybeAiTurn();
    if (options?.fetchProfile !== false) {
      // 토스 미니앱에서는 저장된 세션이 없으면 토스 로그인으로 프로필을 묶는다.
      // 일반 브라우저·개발 환경에서는 조용히 게스트로 계속한다.
      const session = this.ensureTossSession().finally(() => {
        if (this.initialSession === session) this.initialSession = null;
      });
      this.initialSession = session;
    }
  }

  /** A short, unranked opening on the actual board; rules and AI are unchanged. */
  startFirstPlay() {
    // Keep the initial profile/login request alive while the local board is playable.
    if (this.isOnlineMode()) this.online.disconnect();
    this.onlineSide = null;
    this.onlineMatchKind = null;
    this.onlineOpponent = null;
    this.onlineWaiting = false;
    this.onlineStatus = '';
    this.onlineError = false;
    this.matchGeneration += 1;
    this.pendingActionGen = -1;
    this.tutActive = false;
    this.tutFinished = false;
    this.settings = { mode: 'ai', humanColor: 'BLACK', aiDifficulty: 'easy' };
    this.firstPlayPractice = true;
    this.firstPlayGuided = true;
    this.newGame();
  }

  continueFirstPlay() {
    this.firstPlayGuided = false;
    this.notify();
    this.maybeAiTurn();
  }

  private reportLocalFirstMove() {
    const profile = this.profile;
    if (this.destroyed || !profile || profile.hasPlayedMove !== false || !this.firstMoveProgress.hasPlayedMove) return;
    // A send is not an acknowledgement. A later false PROFILE retries this idempotent message.
    this.online.reportFirstMovePlayed();
  }

  private rememberHumanMove() {
    const first = !this.firstMoveProgress.hasPlayedMove;
    this.firstMoveProgress.recordMove();
    if (!first) return;
    void this.syncLocalFirstMove();
  }

  private async syncLocalFirstMove() {
    try {
      // Never create a guest socket while Toss login is still establishing identity.
      if (this.initialSession) await this.initialSession;
      if (this.loginAttempt) await this.loginAttempt;
      if (this.destroyed || !this.firstMoveProgress.hasPlayedMove) return;
      if (!this.online.connected) await this.online.connect();
      this.reportLocalFirstMove();
    } catch { /* Persisted locally; the next authenticated profile response retries. */ }
  }

  /** 로그인 세션이 없으면 토스 로그인을 시도하고, 이후 프로필을 가져온다 */
  private async ensureTossSession(): Promise<void> {
    if (!hasIdentity()) await this.retryTossLogin(true);
    await this.refreshProfile().catch(() => {});
  }

  /** 토스 로그인을 다시 시도한다 (연결 해제 후 재로그인 등) */
  retryTossLogin(silent = false): Promise<boolean> {
    if (this.loginAttempt) return this.loginAttempt;
    const attempt = this.performTossLogin(silent).finally(() => {
      if (this.loginAttempt === attempt) this.loginAttempt = null;
    });
    this.loginAttempt = attempt;
    return attempt;
  }

  private async performTossLogin(silent: boolean): Promise<boolean> {
    // A late IDENTITY from the previous socket must not replace the new login.
    this.online.disconnect();
    if (!silent) {
      this.onlineStatus = '토스 로그인 중…';
      this.notify();
    }
    const outcome = await loginWithToss();
    if (outcome.ok) {
      this.profile = null;
      this.onlineLoggedOut = false;
      this.onlineError = false;
      this.onlineStatus = '';
      this.notify();
      return true;
    }
    if (!silent) {
      this.onlineStatus = outcome.message ?? '토스 로그인에 실패했습니다';
      this.onlineError = !outcome.unavailable;
      this.notify();
    }
    return false;
  }

  /** 모바일과 같은 5단계 인터랙티브 튜토리얼을 시작한다 */
  enterTutorial() {
    this.cancelAiTurn();
    this.clearMoveClock();
    this.forcedResult = null;
    this.firstPlayGuided = false;
    this.firstPlayPractice = false;
    this.tutActive = true;
    this.loadLesson(0);
  }

  exitTutorial() {
    if (!this.tutActive) return;
    this.tutActive = false;
    this.newGame();
  }

  private loadLesson(index: number) {
    const lesson = this.lessons[index]!;
    this.tutIndex = index;
    this.tutFinished = false;
    this.tutSelected = null;
    this.tutAllowed = lesson.move;
    this.tutTitle = lesson.title;
    this.tutCoach = lesson.coach;
    this.tutHint = lesson.hintIdle;
    this.tutShowsGoals = lesson.showGoals;
    this.states = [lesson.state()];
    this.selected = null;
    this.notify();
  }

  private advanceTutorial() {
    if (this.tutIndex >= this.lessons.length - 1) {
      this.tutFinished = true;
      this.tutAllowed = null;
      this.tutSelected = null;
      this.tutShowsGoals = true;
      this.tutTitle = '기본 규칙을 익혔어요';
      this.tutCoach = '이제 컴퓨터와 한 판 두며\n직접 연습해 보세요.';
      this.tutHint = '';
      this.notify();
      return;
    }
    this.loadLesson(this.tutIndex + 1);
  }

  private tapTutorial(r: number, c: number) {
    if (this.tutFinished || !this.tutAllowed) return;
    const move = this.tutAllowed;
    const coord: Coord = { r, c };
    if (move.kind === 'PLACE') {
      if (sameCoord(move.to, coord)) {
        this.states.push(applyMove(this.current(), move));
        this.moveSound.play();
        this.advanceTutorial();
      }
      return;
    }
    if (!this.tutSelected && sameCoord(move.from, coord)) {
      this.tutSelected = coord;
      this.tutHint = this.lessons[this.tutIndex]!.hintArmed;
      this.notify();
      return;
    }
    if (this.tutSelected && sameCoord(move.to, coord)) {
      this.states.push(applyMove(this.current(), move));
      this.moveSound.play();
      this.advanceTutorial();
      return;
    }
    if (this.tutSelected && sameCoord(move.from, coord)) {
      this.tutSelected = null;
      this.tutHint = this.lessons[this.tutIndex]!.hintIdle;
      this.notify();
    }
  }

  destroy() {
    this.destroyed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', this.onPageHide);
      window.removeEventListener('pageshow', this.onPageShow);
    }
    this.stopPresenceHeartbeat();
    this.moveSound.dispose();
    this.detachBoard();
    this.cancelAiTurn();
    this.clearMoveClock();
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.online.disconnect();
    this.listeners.clear();
  }

  private current(): GameState {
    return this.states[this.states.length - 1];
  }

  private isAiMode() {
    return this.settings.mode === 'ai';
  }

  private isOnlineMode() {
    return this.settings.mode === 'online';
  }

  private isQuickMatch() {
    return this.quickGhost !== null || this.onlineMatchKind === 'random' || this.onlineOpponent?.isBot === true;
  }

  /** 랜덤 온라인 대전에서 서버 상태에 맞춰 내 차례 시계를 집행한다 */
  private syncOnlineMoveClock(state: GameState, side = this.onlineSide, turnTimeLeftMs?: number | null) {
    if (this.onlineMatchKind !== 'random' || this.quickGhost) return;
    if (this.serverClock) {
      // 서버가 알려 준 남은 시간만 표시한다. 시간이 다 되면 서버의 MATCH_RESULT가 결과를 정한다.
      this.clearMoveClock();
      if (side && state.turn === side && !getResult(state, this.config) && typeof turnTimeLeftMs === 'number') {
        this.moveDeadline = Date.now() + turnTimeLeftMs;
      }
      return;
    }
    if (side && state.turn === side && !getResult(state, this.config)) {
      this.startMoveClock();
    } else {
      this.clearMoveClock();
    }
  }

  private ensureMoveClock() {
    const enforceable =
      this.quickGhost !== null || (this.isOnlineMode() && this.onlineMatchKind === 'random' && !this.serverClock);
    if (!enforceable) return;
    const state = this.current();
    if (this.forcedResult || getResult(state, this.config) || !this.isMyTurn(state) || this.aiThinking) {
      this.clearMoveClock();
      return;
    }
    if (this.moveDeadline && this.moveDeadline > Date.now()) return;
    this.startMoveClock();
  }

  private startMoveClock() {
    this.clearMoveClock();
    this.moveDeadline = Date.now() + 60_000;
    const token = ++this.moveClockToken;
    this.moveClockTimer = window.setTimeout(() => {
      if (token !== this.moveClockToken) return;
      this.finishAsLoss('timeout');
    }, 60_000);
    this.notify();
  }

  private clearMoveClock() {
    this.moveClockToken += 1;
    if (this.moveClockTimer !== null) {
      window.clearTimeout(this.moveClockTimer);
      this.moveClockTimer = null;
    }
    this.moveDeadline = null;
  }

  private finishAsLoss(reason: 'timeout' | 'forfeit') {
    this.cancelAiTurn();
    this.clearMoveClock();
    this.selected = null;
    this.forcedResult = { winner: opponentOf(this.humanSide), reason };
    this.notify();
  }

  private isMyTurn(state: GameState): boolean {
    if (this.isAiMode()) return state.turn === this.humanSide;
    if (this.isOnlineMode()) return this.onlineSide !== null && state.turn === this.onlineSide;
    return true;
  }

  private canUndo(): boolean {
    if (this.isOnlineMode() || this.quickGhost) return false;
    return this.states.length > 1;
  }

  private applySidesFromSettings() {
    this.humanSide = resolveHumanSide(this.settings.humanColor);
    this.aiSide = opponentOf(this.humanSide);
  }

  private newGame() {
    this.cancelAiTurn();
    this.clearMoveClock();
    this.forcedResult = null;
    this.beginRound();
    this.applySidesFromSettings();
    this.states = [initialState(this.config)];
    this.selected = null;
    this.learningRecorded = false;
    this.notify();
    this.maybeAiTurn();
    this.ensureMoveClock();
  }

  private beginRound() {
    this.gameId = localGameId();
    this.serverResultConfirmed = false;
    this.forcedResult = null;
  }

  private recordLearningIfEnded() {
    try {
      const state = this.current();
      const result = getResult(state, this.config);
      if (!result || !this.isAiMode() || this.quickGhost || this.learningRecorded) return;
      this.learningRecorded = true;
      getBotBrain(this.config).onGameEnd(
        { state, result, config: this.config, settings: this.settings, humanSide: this.humanSide },
        this.aiSide,
      );
    } catch {
      /* 학습 저장 실패가 대국을 막지 않도록 */
    }
  }

  /** 힌트 실패·예외 시에도 합법 수를 반환 */
  private cancelAiTurn() {
    this.aiTurnId++;
    this.aiThinking = false;
  }

  private pickAiMove(state: GameState, maxMs: number, maxDepth: number): Move | null {
    if (this.quickGhost) {
      const decision = this.quickGhost.choose(state, this.config);
      if (decision?.move) {
        this.ghostNote = `${this.quickTape?.ownerName ?? '상대'}\n${decision.note}`;
        this.ghostFidelity = this.quickGhost.fidelity;
        return decision.move;
      }
      this.ghostNote = null;
    }
    const preset = AI_DIFFICULTY_PRESETS[this.settings.aiDifficulty];
    const baseOpts = {
      maxMs,
      maxDepth,
      maxNodes: preset.maxNodes,
      elite: preset.elite ?? false,
      rng: preset.choiceWindow > 0 ? Math.random : undefined,
      rootNoise: preset.rootNoise ?? 0,
      choiceWindow: preset.choiceWindow,
      planStrength: preset.planStrength ?? 1,
      strategyLevel: preset.strategyLevel ?? 1,
    };
    try {
      const brain = getBotBrain(this.config);
      const hintScale = preset.hintScale ?? 1;
      const hints = brain.hintsFor(state, this.aiSide, hintScale);
      const move = chooseMove(state, this.config, { ...baseOpts, hints, botSide: this.aiSide });
      if (move) return move;
    } catch {
      /* 힌트·전략서 오류 시 순수 미니맥스로 폴백 */
    }
    try {
      const move = chooseMove(state, this.config, baseOpts);
      if (move) return move;
    } catch {
      /* ignore */
    }
    const legal = legalMoves(state, this.config);
    return legal[0] ?? null;
  }

  private maybeAiTurn() {
    const state = this.current();
    if (this.firstPlayGuided && humanMoveCount(state.history.length, this.humanSide) >= FIRST_PLAY_TURNS) return;
    if (!this.isAiMode() || this.aiThinking || state.turn !== this.aiSide || getResult(state, this.config) || this.forcedResult) {
      this.ensureMoveClock();
      return;
    }
    this.clearMoveClock();
    this.aiThinking = true;
    const aiTurnId = ++this.aiTurnId;
    const preset = AI_DIFFICULTY_PRESETS[this.settings.aiDifficulty];
    this.notify();
    const wallDeadline = Date.now() + preset.maxMs + 500;
    window.setTimeout(() => {
      if (aiTurnId !== this.aiTurnId) return;
      try {
        const cur = this.current();
        if (!this.isAiMode() || getResult(cur, this.config) || cur.turn !== this.aiSide) return;
        const budget = Math.max(
          100,
          Math.min(preset.maxMs, wallDeadline - Date.now()),
        );
        const move = this.pickAiMove(cur, budget, preset.maxDepth);
        if (move) {
          this.states.push(applyMove(this.current(), move));
          this.moveSound.play();
        }
        this.recordLearningIfEnded();
      } finally {
        if (aiTurnId !== this.aiTurnId) return;
        this.aiThinking = false;
        this.notify();
        const after = this.current();
        if (
          this.isAiMode() &&
          !this.forcedResult &&
          !getResult(after, this.config) &&
          after.turn === this.aiSide &&
          legalMoves(after, this.config).length > 0
        ) {
          this.maybeAiTurn();
        } else {
          this.ensureMoveClock();
        }
      }
    }, 120);
  }

  private notify() {
    this.snapshot = this.buildSnapshot();
    this.renderBoard();
    for (const fn of this.listeners) fn();
  }

  private boardLayout(n: number): { cellSize: number; boardWidth: number } {
    return measureBoardFrame(this.boardEl!, n);
  }

  private lastMoveCells(state: GameState): Coord[] {
    const m = state.history[state.history.length - 1];
    if (!m) return [];
    return m.kind === 'PLACE' ? [m.to] : [m.from, m.to];
  }

  private onCellClick(
    r: number,
    c: number,
    moveTargets: Map<string, Move>,
    placeTargets: Map<string, Move>,
  ) {
    if (this.tutActive) {
      this.tapTutorial(r, c);
      return;
    }
    const state = this.current();
    if (this.isGameOver() || (this.firstPlayGuided && humanMoveCount(state.history.length, this.humanSide) >= FIRST_PLAY_TURNS)) return;
    if (this.aiThinking || !this.isMyTurn(state) || this.onlineReconnecting) return;

    const key = `${r},${c}`;
    const piece = state.board[r][c];
    let move: Move | undefined;

    if (this.selected) {
      move = moveTargets.get(key);
      if (move) {
        this.selected = null;
      } else if (piece && piece.player === state.turn && !(this.selected.r === r && this.selected.c === c)) {
        this.selected = { r, c };
        this.notify();
        return;
      } else {
        this.selected = null;
        this.notify();
        return;
      }
    } else if (piece && piece.player === state.turn) {
      this.selected = { r, c };
      this.notify();
      return;
    } else {
      move = placeTargets.get(key);
    }

    if (!move) return;

    if (this.isOnlineMode()) {
      this.online.sendMove(move);
      this.clearMoveClock();
      this.notify();
      return;
    }

    this.clearMoveClock();
    this.states.push(applyMove(state, move));
    this.moveSound.play();
    this.rememberHumanMove();
    this.recordLearningIfEnded();
    this.notify();
    this.maybeAiTurn();
  }

  /** Keep each input target alive until the screen or board size actually changes. */
  private ensureBoardCells(n: number) {
    if (!this.boardEl || this.boardCells.length === n * n) return;
    this.boardEl.replaceChildren();
    this.boardCells = [];
    const files = 'abcdefghijk';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.title = `${files[c]}${n - r}`;
        cell.setAttribute('aria-label', cell.title);
        if (r === n - 1) {
          const file = document.createElement('span');
          file.className = 'coord coord-file';
          file.textContent = files[c];
          cell.appendChild(file);
        }
        if (c === 0) {
          const rank = document.createElement('span');
          rank.className = 'coord coord-rank';
          rank.textContent = String(n - r);
          cell.appendChild(rank);
        }
        // Reuse the same stone/hint element as well as the button around it.
        cell.appendChild(document.createElement('span'));
        cell.addEventListener('click', () => {
          if (this.boardEl && cell.parentElement === this.boardEl) {
            this.onCellClick(r, c, this.boardMoveTargets, this.boardPlaceTargets);
          }
        });
        this.boardCells.push(cell);
        this.boardEl.appendChild(cell);
      }
    }
  }

  private renderBoard() {
    if (!this.boardEl) return;
    const state = this.current();
    const n = state.board.length;
    const result = this.tutActive ? null : getResult(state, this.config);
    const myTurn = this.isMyTurn(state);
    const moves = this.tutActive
      ? legalMoves(state, this.config).filter((m) => sameMove(m, this.tutAllowed))
      : result || !myTurn
        ? []
        : legalMoves(state, this.config);

    const moveTargets = new Map<string, Move>();
    const placeTargets = new Map<string, Move>();
    for (const m of moves) {
      if (m.kind === 'MOVE' && (this.tutActive ? sameCoord(this.tutSelected ?? this.selected, m.from) : this.selected && m.from.r === this.selected.r && m.from.c === this.selected.c)) {
        moveTargets.set(`${m.to.r},${m.to.c}`, m);
      }
      if (m.kind === 'PLACE') placeTargets.set(`${m.to.r},${m.to.c}`, m);
    }
    this.boardMoveTargets = moveTargets;
    this.boardPlaceTargets = placeTargets;

    const goalBlack = new Set(
      !this.tutActive || this.tutShowsGoals
        ? goalCellsFor('BLACK', this.config).map((g) => `${g.r},${g.c}`)
        : [],
    );
    const goalWhite = new Set(
      !this.tutActive || this.tutShowsGoals
        ? goalCellsFor('WHITE', this.config).map((g) => `${g.r},${g.c}`)
        : [],
    );
    const last = new Set(this.lastMoveCells(state).map((c) => `${c.r},${c.c}`));
    const selectedCell = this.tutActive ? this.tutSelected : this.selected;
    const coachMove = this.firstPlayGuided
      ? firstPlayGuide(state, this.config, humanMoveCount(state.history.length, this.humanSide), this.selected).move
      : null;

    const { cellSize, boardWidth } = this.boardLayout(n);
    this.boardEl.style.gridTemplateColumns = `repeat(${n}, ${cellSize}px)`;
    this.boardEl.style.width = `${boardWidth}px`;
    this.boardEl.style.maxWidth = '100%';
    this.boardEl.style.setProperty('--cell-size', `${cellSize}px`);
    this.ensureBoardCells(n);

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const key = `${r},${c}`;
        const cell = this.boardCells[r * n + c];
        cell.className = 'cell';
        delete cell.dataset.coachTarget;
        if (goalBlack.has(key)) cell.classList.add('goal-black');
        if (goalWhite.has(key)) cell.classList.add('goal-white');
        if (last.has(key)) cell.classList.add('last-move');
        if (selectedCell && selectedCell.r === r && selectedCell.c === c) cell.classList.add('selected');

        if (coachMove) {
          const armed = coachMove.kind === 'MOVE' && sameCoord(this.selected, coachMove.from);
          const target = coachMove.kind === 'PLACE' || armed ? coachMove.to : coachMove.from;
          if (target.r === r && target.c === c) {
            cell.classList.add(coachMove.kind === 'PLACE' ? 'place-hint' : armed ? 'hint-target' : 'hint-source');
            cell.dataset.coachTarget = 'true';
          }
        }

        if (this.tutActive && this.tutAllowed) {
          const allowed = this.tutAllowed;
          if (allowed.kind === 'PLACE' && allowed.to.r === r && allowed.to.c === c) {
            cell.classList.add('place-hint');
          }
          if (allowed.kind === 'MOVE') {
            if (!this.tutSelected && allowed.from.r === r && allowed.from.c === c) {
              cell.classList.add('hint-source');
            }
            if (this.tutSelected && allowed.to.r === r && allowed.to.c === c) {
              cell.classList.add('hint-target');
              if (state.board[r][c]) cell.classList.add('capture');
            }
          }
        }

        const piece = state.board[r][c];
        const content = cell.lastElementChild as HTMLSpanElement;
        content.className = '';
        content.style.display = '';
        content.removeAttribute('role');
        content.removeAttribute('aria-label');
        if (piece) {
          content.className = `piece ${piece.player.toLowerCase()}${piece.type === 'KING' ? ' king' : ''}`;
          content.setAttribute('role', 'img');
          content.setAttribute('aria-label', `${PLAYER_KO[piece.player]} ${piece.type === 'KING' ? '왕' : '호위'}`);
          if (moveTargets.has(key)) cell.classList.add('capture');
        } else if (moveTargets.has(key)) {
          content.className = 'dot';
        } else if (!this.selected && placeTargets.has(key)) {
          content.className = 'place-dot';
        } else {
          content.style.display = 'none';
        }
      }
    }
  }
}

export function stoneHtml(player: Player, n: number): string {
  return Array.from({ length: n }, () => `<span class="stone ${player.toLowerCase()}"></span>`).join('');
}

export { PLAYER_KO, REASON_KO };
