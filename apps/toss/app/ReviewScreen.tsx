import { useEffect, useMemo, useState } from 'react';
import { Button } from '@toss/tds-mobile';
import type { Coord, Move, Player } from '../../../packages/game-core/src';
import { DEFAULT_CONFIG, isGoalCell } from '../../../packages/game-core/src';
import { replayStates } from '../../../src/review/analyze';

export interface ReviewTarget {
  history: Move[];
  /** 복기 아래 버튼으로 같은 종류의 대국을 바로 시작하기 위한 대국 종류 */
  mode: 'online' | 'ai' | 'local';
}

const same = (a: Coord, b: Coord) => a.r === b.r && a.c === b.c;
const touches = (move: Move | null | undefined, coord: Coord) => Boolean(move && (same(move.to, coord) || (move.kind === 'MOVE' && same(move.from, coord))));
const SIDE_KO: Record<Player, string> = { BLACK: '흑', WHITE: '백' };

function useCellSize() {
  const measure = () => Math.max(1, Math.floor((Math.min(window.innerWidth - 40, 390) - 18) / 9));
  const [size, setSize] = useState(measure);
  useEffect(() => {
    const onResize = () => setSize(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

/** 끝난 대국을 한 수씩 되짚는다. 아래에서 바로 다음 대국을 시작할 수 있다. */
export function ReviewScreen({ target, onBack, onPlayAgain }: { target: ReviewTarget; onBack: () => void; onPlayAgain: () => void }) {
  const states = useMemo(() => replayStates(target.history, DEFAULT_CONFIG), [target]);
  const total = target.history.length;
  const [ply, setPly] = useState(total);
  const cellSize = useCellSize();
  const state = states[ply]!;
  const lastMove = ply > 0 ? target.history[ply - 1] : null;
  const go = (next: number) => setPly(Math.max(0, Math.min(total, next)));

  const cells = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const coord = { r, c };
      const classes = ['cell'];
      if (isGoalCell('BLACK', coord, DEFAULT_CONFIG)) classes.push('goal-black');
      if (isGoalCell('WHITE', coord, DEFAULT_CONFIG)) classes.push('goal-white');
      if (touches(lastMove, coord)) classes.push('last-move');
      const piece = state.board[r]![c];
      cells.push(
        <div key={`${r}-${c}`} className={classes.join(' ')} role="gridcell" aria-label={`${'abcdefghi'[c]}${9 - r}${piece ? ` ${SIDE_KO[piece.player]} ${piece.type === 'KING' ? '왕' : '호위'}` : ''}`}>
          {r === 8 && <span className="coord coord-file">{'abcdefghi'[c]}</span>}
          {c === 0 && <span className="coord coord-rank">{9 - r}</span>}
          {piece && <span className={`piece ${piece.player.toLowerCase()}${piece.type === 'KING' ? ' king' : ''}`} />}
        </div>,
      );
    }
  }

  return (
    <div className="ait-screen ait-game ait-review">
      <header className="ait-nav">
        <button type="button" className="ait-nav-back" onClick={onBack} aria-label="뒤로">‹</button>
        <h2>복기</h2>
      </header>
      <div className="ait-board-wrap">
        <div className="ait-board" role="grid" aria-label={`${ply}수 국면`} style={{ gridTemplateColumns: `repeat(9, ${cellSize}px)`, ['--cell-size' as string]: `${cellSize}px` }}>
          {cells}
        </div>
      </div>

      <div className="ait-review-body">
        <div className="ait-review-progress" aria-hidden="true"><i style={{ width: `${total ? (ply / total) * 100 : 0}%` }} /></div>
        <div className="ait-review-steps">
          <button type="button" aria-label="처음으로" disabled={ply === 0} onClick={() => go(0)}>«</button>
          <button type="button" aria-label="이전 수" disabled={ply === 0} onClick={() => go(ply - 1)}>‹</button>
          <strong aria-live="polite">{ply} / {total}</strong>
          <button type="button" aria-label="다음 수" disabled={ply === total} onClick={() => go(ply + 1)}>›</button>
          <button type="button" aria-label="마지막으로" disabled={ply === total} onClick={() => go(total)}>»</button>
        </div>
        <div className="ait-review-action">
          <Button size="large" display="block" onClick={onPlayAgain}>{target.mode === 'online' ? '다시 매칭' : '다시 두기'}</Button>
        </div>
      </div>
    </div>
  );
}
