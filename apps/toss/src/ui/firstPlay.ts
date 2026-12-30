import { legalMoves, type RuleConfig } from '../../../../packages/game-core/src';
import type { Coord, GameState, Move, Player } from '../../../../packages/game-core/src';

const FIRST_MOVE_KEY = 'mongjin.ait.first-move.v1';
export const FIRST_PLAY_TURNS = 3;

/** Only actual moves count; forfeits, matchmaking and the opponent's first move do not. */
export function humanMoveCount(plies: number, side: Player): number {
  return side === 'BLACK' ? Math.ceil(plies / 2) : Math.floor(plies / 2);
}

export function shouldOfferFirstPlay(
  profile: { hasPlayedMove?: boolean } | null,
  hasStoredIdentity: boolean,
  playedLocally: boolean,
): boolean {
  if (playedLocally || profile?.hasPlayedMove === true) return false;
  // An old server or a profile still loading cannot classify a returning player.
  if (profile) return profile.hasPlayedMove === false;
  return !hasStoredIdentity;
}

/** Per-profile progress; never infer a move from a win/loss counter. */
export class FirstMoveProgress {
  private played: boolean;

  constructor(private playerId: string | null) {
    this.played = this.read();
  }

  get hasPlayedMove(): boolean { return this.played; }

  syncProfile(playerId: string, serverPlayed?: boolean): void {
    const guestMove = this.playerId === null && this.played;
    if (this.playerId !== playerId) {
      this.playerId = playerId;
      this.played = this.read();
    }
    if (guestMove || serverPlayed) this.recordMove();
    if (guestMove) {
      try { localStorage.removeItem(`${FIRST_MOVE_KEY}.guest`); } catch { /* Best effort. */ }
    }
  }

  recordMove(): void {
    this.played = true;
    try { localStorage.setItem(this.key(), '1'); } catch { /* Session still works without storage. */ }
  }

  private key(): string { return `${FIRST_MOVE_KEY}.${this.playerId ?? 'guest'}`; }
  private read(): boolean {
    try { return localStorage.getItem(this.key()) === '1'; } catch { return false; }
  }
}

export interface FirstPlayGuide {
  step: number;
  title: string;
  hint: string;
  move: Move | null;
}

/** Recommendations use the real board and canonical legal moves, including after a free choice. */
export function firstPlayGuide(
  state: GameState,
  config: RuleConfig,
  turns: number,
  selected: Coord | null,
): FirstPlayGuide {
  const step = Math.min(turns + 1, FIRST_PLAY_TURNS);
  if (turns >= FIRST_PLAY_TURNS) {
    return { step, title: '첫 3수를 직접 두었어요', hint: '이제 컴퓨터와 계속 두거나, 다른 상대를 만나보세요.', move: null };
  }
  if (state.turn !== 'BLACK') {
    return { step, title: '컴퓨터가 응수하고 있어요', hint: '한 번씩 번갈아 두어요. 다음은 내 차례예요.', move: null };
  }
  const moves = legalMoves(state, config);
  const kingMoves = moves.filter((m) => m.kind === 'MOVE' && state.board[m.from.r][m.from.c]?.type === 'KING');
  const guardMoves = moves.filter((m) => m.kind === 'MOVE' && state.board[m.from.r][m.from.c]?.type === 'GUARD');
  const placements = moves.filter((m) => m.kind === 'PLACE');
  const middle = Math.floor(config.boardSize / 2);
  const forward = (candidates: Move[]) => [...candidates].sort((a, b) => a.to.r - b.to.r || Math.abs(a.to.c - middle) - Math.abs(b.to.c - middle));
  const preferred = turns === 0 ? forward(placements) : turns === 1 ? forward(kingMoves) : forward(guardMoves);
  const move = preferred[0] ?? forward(kingMoves)[0] ?? placements[0] ?? moves[0] ?? null;
  if (!move) return { step, title: '검은 왕을 반대편까지 보내세요', hint: '위쪽 파란 세 칸이 왕의 목적지예요.', move: null };
  if (move.kind === 'PLACE') {
    return { step, title: '왕 앞에 호위를 놓아볼까요?', hint: '파란 테두리의 빈 칸을 눌러보세요.', move };
  }
  const king = state.board[move.from.r][move.from.c]?.type === 'KING';
  const armed = selected?.r === move.from.r && selected.c === move.from.c;
  return {
    step,
    title: king ? '왕을 한 칸 움직여볼까요?' : '호위도 앞으로 움직여보세요',
    hint: armed ? '파란 테두리의 칸을 눌러 옮기세요.' : `파란 테두리의 ${king ? '검은 왕' : '검은 호위'}을 먼저 누르세요.`,
    move,
  };
}
