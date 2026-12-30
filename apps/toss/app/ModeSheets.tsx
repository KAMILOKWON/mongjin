import { useState } from 'react';
import type { AiDifficulty, HumanColorChoice } from '../../../packages/game-data/src';
import type { GameSnapshot } from '@shared/ui/gameController';
import './mode-sheets.css';

// 모드 선택 시트는 모바일 앱(apps/mobile)의 SetupScreen·FriendScreen과 같은 구조를 따른다.

const DIFFICULTIES: ReadonlyArray<{ value: AiDifficulty; label: string; description: string }> = [
  { value: 'easy', label: '쉬움', description: '규칙에 맞는 기본 수를 차분히 둔다' },
  { value: 'normal', label: '보통', description: '초보 전술과 기본 수비를 읽는다' },
  { value: 'hard', label: '어려움', description: '최선 수를 깊게 읽어 빈틈을 놓치지 않는다' },
];

const COLORS: ReadonlyArray<{ value: HumanColorChoice; label: string }> = [
  { value: 'BLACK', label: '흑 선공' },
  { value: 'WHITE', label: '백 후공' },
  { value: 'random', label: '랜덤' },
];

function CheckMarker({ checked }: { checked: boolean }) {
  return <span className={`mode-check${checked ? ' is-checked' : ''}`} aria-hidden="true">
    {checked ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7" /></svg> : null}
  </span>;
}

function ChoiceList<T extends string>({ label, options, value, onSelect }: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onSelect: (value: T) => void;
}) {
  return <section className="mode-choice-group">
    <p className="mode-section-label">{label}</p>
    <div className="mode-choice-list" role="radiogroup" aria-label={label}>
      {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value}
        className="mode-choice" onClick={() => onSelect(option.value)}>
        <span>{option.label}</span>
        <CheckMarker checked={value === option.value} />
      </button>)}
    </div>
  </section>;
}

export function SetupSheetBody({ difficulty, color, onDifficulty, onColor, onStart }: {
  difficulty: AiDifficulty;
  color: HumanColorChoice;
  onDifficulty: (value: AiDifficulty) => void;
  onColor: (value: HumanColorChoice) => void;
  onStart: () => void;
}) {
  const current = DIFFICULTIES.find((item) => item.value === difficulty) ?? DIFFICULTIES[1]!;
  return <div className="mode-sheet">
    <div>
      <ChoiceList label="봇 난이도" options={DIFFICULTIES} value={difficulty} onSelect={onDifficulty} />
      <p className="mode-help">{current.description}</p>
    </div>
    <ChoiceList label="내 색" options={COLORS} value={color} onSelect={onColor} />
    <button type="button" className="ait-primary" onClick={onStart}>대국 시작</button>
  </div>;
}

export function FriendSheetBody({ snap, onCreate, onJoin }: {
  snap: GameSnapshot;
  onCreate: () => void;
  onJoin: (code: string) => void;
}) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const inRoom = snap.onlineMatchKind === 'friend' && snap.onlineRoomId !== null;
  const busy = snap.onlineWaiting && !snap.onlineError;

  const copyCode = async () => {
    if (!snap.onlineRoomId) return;
    try {
      await navigator.clipboard.writeText(snap.onlineRoomId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 클립보드를 쓸 수 없는 WebView에서는 코드를 화면에서 직접 확인 */
    }
  };

  if (inRoom) {
    return <div className="mode-sheet">
      <div className="mode-code-card">
        <span className="mode-code-label">입장코드</span>
        <strong className="mode-code" aria-label={`입장코드 ${snap.onlineRoomId}`}>{snap.onlineRoomId}</strong>
        <span className="mode-code-status" aria-live="polite">{snap.onlineError && snap.onlineStatus ? snap.onlineStatus : '상대를 기다리는 중'}</span>
        <button type="button" className="mode-secondary" onClick={() => void copyCode()}>{copied ? '복사했어요' : '코드 복사'}</button>
      </div>
    </div>;
  }

  return <div className="mode-sheet">
    <p className="mode-intro">친구에게 입장코드를 보내거나, 받은 코드로 입장하세요.</p>
    <button type="button" className="ait-primary" disabled={busy} onClick={onCreate}>입장코드 생성</button>
    <div className="mode-divider" aria-hidden="true"><span>또는</span></div>
    <label className="mode-code-field">
      <span className="mode-section-label">입장코드</span>
      <input
        value={code}
        placeholder="6자리 코드"
        maxLength={6}
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
      />
    </label>
    <button type="button" className="mode-secondary" disabled={busy || code.length !== 6} onClick={() => onJoin(code)}>코드로 참가</button>
    {snap.onlineStatus ? <p className={`mode-status${snap.onlineError ? ' is-error' : ''}`} aria-live="polite">{snap.onlineStatus}</p> : null}
  </div>;
}
