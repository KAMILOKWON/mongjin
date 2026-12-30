import { applyMove } from '../core/apply';
import type { RuleConfig } from '../core/config';
import { getResult } from '../core/result';
import { initialState, legalMoves } from '../core/rules';
import type { GameState, Move, Player } from '../core/types';

/**
 * 복기에서 짚는 "결정적 실수". 규칙으로만 판정하므로 틀린 지적이 없다.
 * - missed-win: 한 수로 이길 수 있었는데 다른 수를 뒀다
 * - allowed-win: 막을 수 있었는데, 둔 수 때문에 상대가 바로 이길 수 있게 됐다
 */
export type ReviewMistakeKind = 'missed-win' | 'allowed-win';

export interface ReviewMistake {
  /** 기보에서 이 수의 위치(0부터). 화면에는 ply + 1수로 보인다. */
  ply: number;
  side: Player;
  kind: ReviewMistakeKind;
  /** 실제로 둔 수 */
  played: Move;
  /** 이 국면에서 뒀어야 할 수 */
  better: Move;
  /** allowed-win일 때 상대가 이길 수 있었던 수 */
  threat: Move | null;
}

export interface GameReview {
  /** states[k]는 k수를 둔 뒤의 국면. states[0]은 첫 국면이다. */
  states: GameState[];
  mistakes: ReviewMistake[];
}

function winningMoves(state: GameState, config: RuleConfig): Move[] {
  return legalMoves(state, config).filter((move) => getResult(applyMove(state, move), config)?.winner === state.turn);
}

function opponentWinsNext(state: GameState, move: Move, config: RuleConfig): Move | null {
  const after = applyMove(state, move);
  if (getResult(after, config)) return null;
  return winningMoves(after, config)[0] ?? null;
}

export function replayStates(history: Move[], config: RuleConfig, start: GameState = initialState(config)): GameState[] {
  const states = [start];
  for (const move of history) states.push(applyMove(states[states.length - 1]!, move));
  return states;
}

/**
 * 끝난 대국을 되짚어 결정적 실수를 찾는다.
 * `suggest`는 막는 수가 여러 개일 때 AI가 고른 수를 우선 추천하기 위한 선택 입력이다.
 * AI가 고른 수도 규칙으로 안전한지 다시 확인하고, 안전하지 않으면 규칙으로 찾은 수를 쓴다.
 */
export function reviewGame(
  history: Move[],
  config: RuleConfig,
  sides: Player[],
  suggest?: (state: GameState) => Move | null,
  start?: GameState,
): GameReview {
  const states = replayStates(history, config, start);
  const mistakes: ReviewMistake[] = [];
  history.forEach((played, ply) => {
    const before = states[ply]!;
    if (!sides.includes(before.turn) || getResult(before, config)) return;
    if (getResult(states[ply + 1]!, config)?.winner === before.turn) return;

    const wins = winningMoves(before, config);
    if (wins.length > 0) {
      mistakes.push({ ply, side: before.turn, kind: 'missed-win', played, better: wins[0]!, threat: null });
      return;
    }

    const threat = opponentWinsNext(before, played, config);
    if (!threat) return;
    const safe = legalMoves(before, config).filter((move) => !opponentWinsNext(before, move, config)
      && getResult(applyMove(before, move), config)?.winner !== (before.turn === 'BLACK' ? 'WHITE' : 'BLACK'));
    if (safe.length === 0) return; // 이미 어떤 수로도 막을 수 없던 국면은 이 수의 실수가 아니다.
    const suggested = suggest?.(before) ?? null;
    const better = suggested && safe.some((move) => JSON.stringify(move) === JSON.stringify(suggested)) ? suggested : safe[0]!;
    mistakes.push({ ply, side: before.turn, kind: 'allowed-win', played, better, threat });
  });
  return { states, mistakes };
}
