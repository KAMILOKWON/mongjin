import type { Player } from '../../../src/core/types';
import { scoreLabel } from '../../../src/ui/uxCopy';
import whiteGuard from '../assets/ui/stone-white-guard.png';
import blackGuard from '../assets/ui/stone-black-guard.png';
import { AppIcon } from './Brand';
import { fill } from './copy';
import { useSettings } from './settings';

const labels = {
  ko: { white: '백', black: '흑', me: '나', guard: '호위', guardsRemaining: '{side} 호위 {count}개 남음', remaining: '남은 시간', opponentTurn: '상대 차례' },
  en: { white: 'White', black: 'Black', me: 'You', guard: 'Guards', guardsRemaining: '{side}: {count} guards remaining', remaining: 'Time left', opponentTurn: 'Opponent’s turn' },
  ja: { white: '白', black: '黒', me: '自分', guard: '護衛', guardsRemaining: '{side}の護衛、残り{count}個', remaining: '残り時間', opponentTurn: '相手の番' },
  zh: { white: '白', black: '黑', me: '你', guard: '护卫', guardsRemaining: '{side}剩余{count}个护卫', remaining: '剩余时间', opponentTurn: '对手回合' },
  'zh-Hant': { white: '白', black: '黑', me: '你', guard: '護衛', guardsRemaining: '{side}剩餘{count}個護衛', remaining: '剩餘時間', opponentTurn: '對手回合' },
};

export interface SeatData { name: string; rating?: number | null; me?: boolean }
export function SeatRow({ white, black, turn, active = true }: {
  white: SeatData; black: SeatData; turn: Player; active?: boolean;
}) {
  const { locale } = useSettings();
  const copy = labels[locale];
  return <div className="ait-seats" data-waiting-protected>
    {(['WHITE', 'BLACK'] as const).map(player => {
      const seat = player === 'WHITE' ? white : black;
      return <section key={player} className={`ait-seat is-${player.toLowerCase()}${active && turn === player ? ' is-active' : ''}`}>
        <img className="ait-seat-stone" src={player === 'WHITE' ? whiteGuard : blackGuard} alt="" draggable={false} />
        <div className="ait-seat-info"><div className="ait-seat-name"><strong>{seat.name}</strong>{seat.me && <span className="ait-seat-me">{copy.me}</span>}</div>
          <span className="ait-seat-detail"><span>{player === 'WHITE' ? copy.white : copy.black}</span>{seat.rating != null && <span>{scoreLabel(seat.rating, locale)}</span>}</span>
        </div>
      </section>;
    })}
  </div>;
}

export function GuardTray({ player, count, active }: { player: Player; count: number; active: boolean }) {
  const copy = labels[useSettings().locale];
  const label = player === 'WHITE' ? copy.white : copy.black;
  return <section className={`ait-guard-tray is-${player.toLowerCase()}${active ? ' is-active' : ''}`} aria-label={fill(copy.guardsRemaining, { side: label, count })}>
    <header className="ait-guard-tray-label"><strong>{label} {copy.guard}</strong><span>{count} / 8</span></header>
    <div className="ait-guard-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <span className="ait-guard-slot" key={index}>
      {index < count && <img src={player === 'WHITE' ? whiteGuard : blackGuard} alt="" draggable={false} />}
    </span>)}</div>
  </section>;
}

export function TurnRow({ turn, label, detail }: { turn: Player; label: string; detail?: string | null }) {
  return <div className={`ait-turn${turn === 'WHITE' ? ' is-white' : ' is-black'}`} role="status">
    <AppIcon name={turn === 'WHITE' ? 'turn-right' : 'turn-left'} size={28} /><strong>{label}</strong>{detail && <span>{detail}</span>}
  </div>;
}

export function MoveClock({ remaining, waiting }: { remaining: number; waiting: boolean }) {
  const copy = labels[useSettings().locale];
  const running = remaining > 0 && !waiting;
  const label = running ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}` : '—:—';
  return <div className={`ait-clock${running && remaining <= 10 ? ' is-urgent' : ''}`} role="timer" aria-label={running ? `${copy.remaining} ${label}` : copy.opponentTurn}>
    <span>{running ? copy.remaining : copy.opponentTurn}</span><strong>{label}</strong>
  </div>;
}
