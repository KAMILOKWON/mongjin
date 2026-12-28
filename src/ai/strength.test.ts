import { describe, expect, it } from 'vitest';
import type { GameState, Move, Player } from '../core/types';
import { DEFAULT_CONFIG } from '../core/config';
import { findKing, goalCellsFor, initialState, legalMoves } from '../core/rules';
import { applyMove } from '../core/apply';
import { getResult } from '../core/result';
import { chooseMove, type AiOptions } from './ai';
import { AI_DIFFICULTY_PRESETS } from '../game/settings';

const CFG = { ...DEFAULT_CONFIG };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 사용자가 발견했던 필승 전략: 왕 단독 돌진 (호위 미사용) */
function rushBot(state: GameState, rand: () => number): Move {
  const moves = legalMoves(state, CFG);
  const me = state.turn;
  const king = findKing(state, me)!;
  const goals = goalCellsFor(me, CFG);
  const dist = (r: number, c: number) =>
    Math.min(...goals.map((g) => Math.max(Math.abs(g.r - r), Math.abs(g.c - c))));
  const kingMoves = moves.filter(
    (m): m is Extract<Move, { kind: 'MOVE' }> =>
      m.kind === 'MOVE' && m.from.r === king.r && m.from.c === king.c,
  );
  if (kingMoves.length) {
    const best = Math.min(...kingMoves.map((m) => dist(m.to.r, m.to.c)));
    const bests = kingMoves.filter((m) => dist(m.to.r, m.to.c) === best);
    return bests[Math.floor(rand() * bests.length)];
  }
  return moves[Math.floor(rand() * moves.length)];
}

function randomBot(state: GameState, rand: () => number): Move {
  const moves = legalMoves(state, CFG);
  return moves[Math.floor(rand() * moves.length)];
}

/** 왕을 전진시키지 않는 수비 전용 상대 — AI가 승리 계획을 완주하는지 검증한다. */
function passiveBot(state: GameState, rand: () => number): Move {
  const moves = legalMoves(state, CFG);
  const nonKing = moves.filter((move) => {
    if (move.kind === 'PLACE') return true;
    return state.board[move.from.r][move.from.c]?.type !== 'KING';
  });
  const pool = nonKing.length > 0 ? nonKing : moves;
  return pool[Math.floor(rand() * pool.length)]!;
}

function playMatch(
  aiSide: Player,
  bot: (s: GameState, rand: () => number) => Move,
  rand: () => number,
  maxPlies = 400,
  aiOpts: AiOptions = { maxMs: 5_000, maxDepth: 8, maxNodes: 6_000 },
): Player | 'cap' {
  let state = initialState(CFG);
  for (let ply = 0; ply < maxPlies; ply++) {
    const result = getResult(state, CFG);
    if (result) return result.winner;
    const move =
      state.turn === aiSide
        ? chooseMove(state, CFG, {
            ...aiOpts,
          })!
        : bot(state, rand);
    state = applyMove(state, move);
  }
  return 'cap';
}

describe('AI 강함 회귀 테스트', () => {
  it(
    '보통 AI도 양 진영에서 수동적인 상대를 상대로 승리 계획을 완주한다',
    () => {
      const preset = AI_DIFFICULTY_PRESETS.normal;
      const aiOpts: AiOptions = {
        maxMs: 5_000,
        maxDepth: preset.maxDepth,
        // CI의 느린 CPU에서도 worker RPC 제한에 걸리지 않도록 축소 예산을
        // 사용한다. 제품 프리셋보다 적은 노드에서도 계획을 완주해야 한다.
        maxNodes: Math.min(preset.maxNodes, 350),
        rootNoise: preset.rootNoise,
        planStrength: preset.planStrength,
        rng: mulberry32(101),
      };
      expect(playMatch('BLACK', passiveBot, mulberry32(201), 160, aiOpts)).toBe('BLACK');
      aiOpts.rng = mulberry32(102);
      expect(playMatch('WHITE', passiveBot, mulberry32(202), 160, aiOpts)).toBe('WHITE');
    },
    30_000,
  );

  it(
    '백 AI는 "왕 단독 돌진" 전략을 3판 중 2판 이상 응징한다',
    () => {
      const rand = mulberry32(42);
      const preset = AI_DIFFICULTY_PRESETS.hard;
      const aiOpts: AiOptions = {
        maxMs: 4_800,
        maxDepth: preset.maxDepth,
        maxNodes: 8_000,
        choiceWindow: preset.choiceWindow,
        planStrength: preset.planStrength,
        strategyLevel: preset.strategyLevel,
        elite: preset.elite,
      };
      let wins = 0;
      for (let g = 0; g < 3; g++) {
        aiOpts.rng = mulberry32(500 + g);
        if (playMatch('WHITE', rushBot, rand, 400, aiOpts) === 'WHITE') wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(2);
    },
    // 수당 maxMs 4.8초 × 3판이라 단독 실행에서도 20초를 넘는다.
    // 아래 무작위 봇 테스트와 같은 90초로 맞춘다.
    90_000,
  );

  it(
    '흑 AI는 무작위 봇을 3판 중 2판 이상 이긴다',
    () => {
      const rand = mulberry32(7);
      let wins = 0;
      for (let g = 0; g < 3; g++) {
        if (playMatch('BLACK', randomBot, rand) === 'BLACK') wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(2);
    },
    90_000,
  );
});
