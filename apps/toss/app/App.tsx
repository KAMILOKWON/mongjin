import { tutorialIntro } from '../../../src/ui/tutorialIntro';
import { Component, type ErrorInfo, type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { TDSMobileAITProvider } from '@toss/tds-mobile-ait';
import {
  Button,
  Paragraph,
} from '@toss/tds-mobile';
import { GameController, type GameSnapshot } from '@shared/ui/gameController';
import { FIRST_PLAY_TURNS, humanMoveCount } from '@shared/ui/firstPlay';
import { HomeBannerAd, useGameInterstitialAd } from '@shared/platform/ads';
import {
  claimPromotionReward,
  isPromotionTestBuild,
  promotionTestRewards,
  recordCompletedGameForPromotions,
  type PromotionClaimResult,
  type PromotionReward,
} from '@shared/platform/promotion';
import {
  AI_DIFFICULTY_PRESETS,
  opponentOf,
  type AiDifficulty,
  type HumanColorChoice,
  type OpponentMode,
} from '../../../packages/game-data/src';
import '@shared/ui/board.css';
import './ait.css';
import blackKingUrl from '../assets/ui/stone-black-king.png';
import blackGuardUrl from '../assets/ui/stone-black-guard.png';
import whiteKingUrl from '../assets/ui/stone-white-king.png';

import { RankingScreen } from './RankingScreen';
import { ResultDialog, type ResultAgainAction } from './ResultDialog';
import { TournamentScreen } from './TournamentScreen';
import { TournamentSession, type TournamentEntryIntent } from './tournamentSession';
import { SeatRow as GameSeats, GuardTray, MoveClock, TurnRow } from './GamePresentation';
import { SheetDialog } from './SheetDialog';
import { FriendSheetBody, SetupSheetBody } from './ModeSheets';
import { AppIcon, BrandTitle, ScreenNav } from './Brand';
import { ReviewScreen, type ReviewTarget } from './ReviewScreen';
import { InboxScreen } from './InboxScreen';
import { ProfileScreen } from './ProfileScreen';
import { InvitationDialog } from './InvitationDialog';
import { useCopy } from './copy';
import { useInbox } from './useInbox';
import { storedPlayerId } from '@shared/net/online';
import { launchTournamentId } from '@shared/platform/share';

const game = new GameController();

type Screen = 'home' | 'setup' | 'match' | 'friend' | 'game' | 'profile' | 'inbox' | 'tutorial' | 'ranking' | 'first-play' | 'tournament' | 'review';

const MODE_LABEL: Record<OpponentMode, string> = {
  ai: '컴퓨터 대전',
  local: '같이 두기',
  online: '랜덤 대전',
  ghost: '빠른 대전',
};

const AI_SETUP_KEY = 'mongjin.toss.ai-setup.v1';

/** 마지막으로 고른 컴퓨터 대국 난이도·색. 저장값이 없거나 깨졌으면 보통·흑이다. */
function loadAiSetup(): { difficulty: AiDifficulty; color: HumanColorChoice } {
  try {
    const value = JSON.parse(localStorage.getItem(AI_SETUP_KEY) ?? 'null') as { difficulty?: unknown; color?: unknown } | null;
    const difficulty = value?.difficulty === 'easy' || value?.difficulty === 'normal' || value?.difficulty === 'hard' ? value.difficulty : 'normal';
    const color = value?.color === 'BLACK' || value?.color === 'WHITE' || value?.color === 'random' ? value.color : 'BLACK';
    return { difficulty, color };
  } catch {
    return { difficulty: 'normal', color: 'BLACK' };
  }
}

function saveAiSetup(setup: { difficulty: AiDifficulty; color: HumanColorChoice }) {
  try { localStorage.setItem(AI_SETUP_KEY, JSON.stringify(setup)); } catch { /* WebView 저장소가 막혀도 대국은 계속한다 */ }
}

function useGameSnapshot() {
  return useSyncExternalStore(
    (cb) => game.subscribe(cb),
    () => game.getSnapshot(),
    () => game.getSnapshot(),
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[mongjin]', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="ait-error">
          <Paragraph typography="t4" fontWeight="bold" color="red500">
            오류가 발생했어요
          </Paragraph>
          <Paragraph typography="t7" color="adaptive-grey-700">
            {this.state.error}
          </Paragraph>
        </div>
      );
    }
    return this.props.children;
  }
}

function PreviewBoard() {
  const cells = Array.from({ length: 81 }, (_, index) => {
    const r = Math.floor(index / 9);
    const c = index % 9;
    const goal = (r === 0 || r === 8) && c >= 3 && c <= 5;
    const king = (r === 0 || r === 8) && c === 4;
    return (
      <div key={index} className={`ait-preview-cell${goal ? (r === 0 ? ' goal-black' : ' goal-white') : ''}`}>
        {king && (
          <img
            className="ait-preview-king"
            src={r === 8 ? blackKingUrl : whiteKingUrl}
            alt=""
          />
        )}
      </div>
    );
  });
  return (
    <div className="ait-preview-board">
      <div className="ait-preview-grid">{cells}</div>
    </div>
  );
}

function HomeScreen({
  onSelect,
  onProfile,
  onInbox,
  unreadCount,
  onRanking,
  onTutorial,
  onFriend,
  profileName,
  profileMeta,
  needsFirstPlay,
  onFirstPlay,
}: {
  onSelect: (mode: OpponentMode) => void;
  onProfile: () => void;
  onInbox: () => void;
  unreadCount: number;
  onRanking: () => void;
  onTutorial: () => void;
  onFriend: () => void;
  profileName: string;
  profileMeta: string;
  needsFirstPlay: boolean;
  onFirstPlay: () => void;
}) {
  const copy = useCopy();
  return (
    <div className="ait-screen ait-home">
      <div className="ait-home-content">
      <div className="ait-home-top">
        <header className="ait-hero" data-waiting-protected>
          <h1><BrandTitle title="몽진" size={44} /></h1>
        </header>
        <div className="ait-home-actions" data-waiting-protected>
          <button
            type="button"
            className="ait-profile-link"
            onClick={onInbox}
            aria-label={unreadCount > 0 ? `${copy.inbox}, ${unreadCount}` : copy.inbox}
          >
            <span className="ait-profile-icon">
              <AppIcon name="mail" size={21} />
              {unreadCount > 0 && <span className="ait-unread-badge" aria-hidden="true">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </span>
            <span>{copy.inbox}</span>
          </button>
          <button
            type="button"
            className="ait-profile-link"
            onClick={onProfile}
            aria-label={`${copy.profile}, ${profileName}, ${profileMeta}`}
          >
            <span className="ait-profile-icon"><AppIcon name="profile" size={21} /></span>
            <span>{copy.profile}</span>
          </button>
        </div>
      </div>

      <div className="ait-main-tabs" role="tablist" aria-label="메인 메뉴">
        <button role="tab" aria-selected="true">대국</button>
        <button role="tab" aria-selected="false" onClick={onRanking}>랭킹</button>
      </div>
      {/* 대회가 끝나 홈에는 대회 안내 덮개와 대회 목록 행을 두지 않는다. */}
      <div className="ait-board-stage">
        <div className="ait-preview-wrap" aria-hidden="true">
          <PreviewBoard />
        </div>
      </div>

      <section className="ait-home-dock" aria-label="대국 방식">
        <button type="button" className="ait-home-start" onClick={needsFirstPlay ? onFirstPlay : () => onSelect('online')}>
          <span>{needsFirstPlay ? '첫 3수 두어보기' : '빠른 대전'}</span>
          <AppIcon name="forward" size={20} />
        </button>

        <div className="ait-home-menu" data-waiting-protected>
          {needsFirstPlay && <button type="button" className="ait-home-row" onClick={() => onSelect('online')}><span>빠른 대전</span><AppIcon name="forward" size={20} /></button>}
          <button type="button" className="ait-home-row" onClick={onFriend}><span>친구</span><AppIcon name="forward" size={20} /></button>
          <button type="button" className="ait-home-row" onClick={() => onSelect('ai')}><span>컴퓨터</span><AppIcon name="forward" size={20} /></button>
          <button type="button" className="ait-home-row" onClick={() => onSelect('local')}><span>같이 두기</span><AppIcon name="forward" size={20} /></button>
        </div>
        <button type="button" className="ait-text-btn" onClick={onTutorial}>규칙 배우기</button>
        {isPromotionTestBuild && <PromotionTestPanel />}
      </section>
      </div>
      <HomeBannerAd />
    </div>
  );
}

function promotionResultMessage(result: PromotionClaimResult, amount: number): string {
  switch (result.status) {
    case 'success':
      return `토스 포인트 ${amount}원 테스트를 완료했어요`;
    case 'already-claimed':
      return '오늘의 토스 포인트를 이미 받았어요';
    case 'unsupported':
      return '토스 앱을 최신 버전으로 업데이트해 주세요';
    case 'error':
      return result.code
        ? `토스 포인트 지급 실패 (${result.code})`
        : '토스 포인트 지급을 확인하지 못했어요';
  }
}

function PromotionTestButton({ reward }: { reward: PromotionReward }) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const runTest = () => {
    setStatus('pending');
    setMessage('테스트 API를 호출하고 있어요');
    void claimPromotionReward(reward).then((result) => {
      const succeeded = result.status === 'success' || result.status === 'already-claimed';
      setStatus(succeeded ? 'success' : 'error');
      setMessage(promotionResultMessage(result, reward.amount));
    });
  };

  return (
    <div className="ait-promotion-test-item">
      <span>{reward.label} {reward.amount}원 테스트 지급</span>
      <button
        type="button"
        onClick={runTest}
        disabled={status === 'pending' || status === 'success'}
      >
        {status === 'pending' ? '호출 중…' : status === 'success' ? '호출 완료' : '테스트 호출'}
      </button>
      {message && (
        <small className={status === 'error' ? 'is-error' : ''} role="status">
          {message}
        </small>
      )}
    </div>
  );
}

function PromotionTestPanel() {
  return (
    <section className="ait-promotion-test" aria-label="프로모션 API 테스트">
      <strong>프로모션 API 테스트</strong>
      <span>실제 포인트는 차감되지 않아요</span>
      {promotionTestRewards.map((reward) => (
        <PromotionTestButton key={reward.id} reward={reward} />
      ))}
    </section>
  );
}

function MatchScreen({
  onBack,
  onRetry,
  onRelogin,
}: {
  onBack: () => void;
  onRetry: () => void;
  onRelogin: () => void;
}) {
  const snap = useGameSnapshot();

  return (
    <div className="ait-screen">
      <ScreenNav title="빠른 대전" onBack={onBack} />
      <div className="ait-screen-body ait-match-body">
        <>
          <div className="ait-match-pulse" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <p className="ait-lead">상대를 찾는 중</p>
          {snap.onlineStatus && !/^(랜덤 )?상대를? 찾는 중[.…]*$/.test(snap.onlineStatus) ? (
            <Paragraph typography="t6" color="adaptive-grey-600" style={{ textAlign: 'center' }}>
              {snap.onlineStatus}
            </Paragraph>
          ) : null}
          {snap.onlineLoggedOut ? (
            <Button size="large" display="block" onClick={onRelogin}>
              토스로 다시 로그인
            </Button>
          ) : (
            snap.onlineError && (
              <button type="button" className="ait-primary" onClick={onRetry}>다시 찾기</button>
            )
          )}
        </>
      </div>
    </div>
  );
}

function SeatRow({ snap }: { snap: GameSnapshot }) {
  const mySide = snap.onlineSide ?? (snap.settings.mode === 'ai' ? snap.humanSide : null);
  const seat = (player: 'WHITE' | 'BLACK') => {
    const mine = mySide === player;
    const opponent = mySide && opponentOf(mySide) === player ? snap.onlineOpponent : null;
    return { name: mine ? snap.visibleProfile?.name ?? '나' : opponent?.name ?? '상대',
      rating: mine ? snap.visibleProfile?.rating : opponent?.rating, me: mine };
  };
  return <GameSeats white={seat('WHITE')} black={seat('BLACK')} turn={snap.state.turn} active={!snap.resultTitle} />;
}

function FirstPlayScreen({ onLeave, onMatch, onContinue }: { onLeave: () => void; onMatch: () => void; onContinue: () => void }) {
  const snap = useGameSnapshot();
  const boardRef = useRef<HTMLDivElement>(null);
  const guide = snap.firstPlayGuide;
  const turns = Math.min(FIRST_PLAY_TURNS, humanMoveCount(snap.state.history.length, 'BLACK'));

  useLayoutEffect(() => {
    if (boardRef.current) game.attachBoard(boardRef.current);
    return () => game.detachBoard();
  }, []);
  useEffect(() => {
    const refresh = () => game.refreshBoardLayout();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : null;
    if (boardRef.current?.parentElement) observer?.observe(boardRef.current.parentElement);
    window.addEventListener('resize', refresh);
    return () => { observer?.disconnect(); window.removeEventListener('resize', refresh); };
  }, []);

  return (
    <div className="ait-screen ait-first-play">
      <ScreenNav title="첫 대국 체험" onBack={onLeave} />
      <div className="ait-first-goal">
        <img src={blackKingUrl} alt="내 검은 왕" />
        <p><strong>왕을 위쪽 목적지까지</strong><span>컴퓨터와 세 수만 함께 두어봐요.</span></p>
      </div>
      <section className="ait-first-coach" aria-live="polite" aria-atomic="true">
        <div className="ait-first-progress" aria-label={`직접 둔 수 ${turns} / ${FIRST_PLAY_TURNS}`}>
          {Array.from({ length: FIRST_PLAY_TURNS }, (_, i) => <span key={i} className={i < turns ? 'is-done' : ''} />)}
          <small>{turns} / {FIRST_PLAY_TURNS}</small>
        </div>
        <h3>{guide?.title}</h3>
        <p>{guide?.hint}</p>
      </section>
      <div className="ait-board-wrap"><div ref={boardRef} className="ait-board" /></div>
      <div className="ait-first-actions">
        {snap.firstPlayComplete ? (
          <>
            <Button size="large" display="block" onClick={onContinue}>AI와 계속 두기</Button>
            <button type="button" className="ait-text-btn" onClick={onMatch}>실전 대국으로</button>
          </>
        ) : (
          <button type="button" className="ait-text-btn" onClick={onMatch}>바로 대국하기</button>
        )}
      </div>
    </div>
  );
}

/** 내 연결이 끊겼거나 상대 재접속을 기다리는 동안만 보인다. */
function ConnectionNotice({ snap }: { snap: GameSnapshot }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!snap.opponentAwayUntil) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [snap.opponentAwayUntil]);
  const awaySeconds = snap.opponentAwayUntil ? Math.max(0, Math.ceil((snap.opponentAwayUntil - now) / 1000)) : 0;
  const message = snap.onlineReconnecting
    ? '연결이 끊겼어요\n다시 연결하는 중'
    : awaySeconds > 0
      ? `상대 연결을 기다리는 중\n${Math.floor(awaySeconds / 60)}:${String(awaySeconds % 60).padStart(2, '0')}`
      : null;
  if (!message) return null;
  return (
    <p className={`ait-connection-note${snap.onlineReconnecting ? ' is-error' : ''}`} role="status" aria-live="polite">
      {message.split('\n').map((part, index) => <span key={index}>{part}</span>)}
    </p>
  );
}

/** 결과 화면의 두 번째 버튼: 친구 대전은 재대결, 빠른 대전은 다시 매칭, 컴퓨터·같이 두기는 다시 두기 */
function resultAgainAction(snap: GameSnapshot, onPlayAgain: () => void): ResultAgainAction | null {
  if (snap.isFirstPlayPractice) return null;
  if (snap.settings.mode === 'online' && snap.onlineMatchKind === 'friend') {
    if (snap.rematch === 'unavailable') return null;
    return {
      label: snap.rematch === 'waiting' ? '친구의 응답을 기다리는 중' : snap.rematch === 'requested' ? '재대결 수락' : '재대결',
      disabled: snap.rematch === 'waiting',
      keepOpen: true,
      onClick: () => game.requestRematch(),
    };
  }
  if (snap.settings.mode === 'online') return { label: '다시 매칭', onClick: onPlayAgain };
  return { label: '다시 두기', onClick: onPlayAgain };
}

function GameScreen({ onLeave, onResultConfirm, onPlayAgain, onReview }: { onLeave: () => void; onResultConfirm: () => void; onPlayAgain: () => void; onReview: () => void }) {
  const snap = useGameSnapshot();
  const boardRef = useRef<HTMLDivElement>(null);
  const isWhiteTurn = snap.state.turn === 'WHITE';
  const quickFallback = snap.onlineOpponent?.isBot === true;
  const quick = snap.onlineMatchKind === 'random' || quickFallback;
  const turnDetail = !quick ? snap.turnLabel.split('\n').slice(1).join(' ') : null;
  const modeLabel = MODE_LABEL[snap.settings.mode];
  const chip =
    snap.isFirstPlayPractice ? '연습 대국 (컴퓨터 쉬움)' : snap.onlineOpponent
      ? snap.onlineOpponent.name
      : snap.settings.mode === 'ai'
      ? `컴퓨터 ${AI_DIFFICULTY_PRESETS[snap.settings.aiDifficulty].label}`
      : modeLabel;
  const friendRunning =
    snap.settings.mode === 'online' && snap.onlineMatchKind === 'friend' && !snap.resultTitle && snap.onlineSide !== null;
  const canResign = quick && !snap.resultTitle;
  // 'resign' = 항복 확인, 'leave' = 친구 대국 종료 확인
  const [ask, setAsk] = useState<null | 'resign' | 'leave' | 'reset'>(null);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    const tick = () => {
      setRemaining(snap.moveDeadline ? Math.max(0, Math.ceil((snap.moveDeadline - Date.now()) / 1000)) : 0);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [snap.moveDeadline]);

  useLayoutEffect(() => {
    if (boardRef.current) game.attachBoard(boardRef.current);
    return () => game.detachBoard();
  }, []);

  useEffect(() => {
    const onResize = () => game.refreshBoardLayout();
    window.addEventListener('resize', onResize);
    const wrap = boardRef.current?.parentElement;
    const ro =
      wrap && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (wrap && ro) ro.observe(wrap);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    setAsk(null);
  }, [snap.resultTitle]);

  const leaveLabel = snap.resultTitle ? '나가기' : canResign ? '항복' : friendRunning ? '대국 종료' : '새 게임';

  const primaryAction = () => {
    if (snap.resultTitle) {
      onResultConfirm();
      return;
    }
    if (canResign) {
      setAsk('resign');
      return;
    }
    if (friendRunning) {
      setAsk('leave');
      return;
    }
    setAsk('reset');
  };

  const confirmAction = () => {
    if (ask === 'resign') game.resign();
    else if (ask === 'leave') onLeave();
    else if (ask === 'reset') game.reset();
    setAsk(null);
  };

  /** 뒤로 가기: 진행 중 빠른 대전은 항복 확인, 그 외에는 메인으로 나간다 */
  const backAction = () => {
    if (snap.resultTitle) {
      onResultConfirm();
      return;
    }
    if (canResign) {
      setAsk('resign');
      return;
    }
    if (friendRunning) {
      setAsk('leave');
      return;
    }
    setAsk('leave');
  };

  return (
    <div className="ait-screen ait-game">
      <ScreenNav title={quick ? '빠른 대전' : chip} onBack={backAction} />

      <ConnectionNotice snap={snap} />
      {snap.onlineOpponent && <SeatRow snap={snap} />}

      <div className="ait-board-wrap">
        <div ref={boardRef} className="ait-board" />
      </div>

      <section className="ait-hud">
        {!snap.resultTitle && (
          <>
            <TurnRow turn={snap.state.turn} label={isWhiteTurn ? '백 차례' : '흑 차례'} detail={turnDetail} />
          </>
        )}
        {snap.onlineStatus && snap.settings.mode === 'online' && (snap.onlineError || !snap.onlineOpponent) && (
          <p className={`ait-online-note${snap.onlineError ? ' is-error' : ''}`}>{snap.onlineStatus}</p>
        )}
        <div className="ait-guard-trays">
          <GuardTray
            player="WHITE"
            count={snap.state.guardsInHand.WHITE}
            active={!snap.resultTitle && isWhiteTurn}
          />
          <GuardTray
            player="BLACK"
            count={snap.state.guardsInHand.BLACK}
            active={!snap.resultTitle && !isWhiteTurn}
          />
        </div>
      </section>

      <div className={`ait-actions${quick ? ' ait-controls' : ''}`} data-waiting-protected>
        {quick ? <MoveClock remaining={remaining} waiting={Boolean(snap.resultTitle) || snap.aiThinking || !snap.isMyTurn} />
          : snap.settings.mode === 'online' ? <div />
          : <button type="button" className="ait-text-action" disabled={!snap.canUndo || snap.aiThinking} onClick={() => game.undo()}>무르기</button>}
        <button type="button" className="ait-plain-action" disabled={snap.aiThinking && snap.settings.mode !== 'online' && !quickFallback} onClick={primaryAction}>{leaveLabel}</button>
      </div>
      <SheetDialog open={ask !== null} kind="dialog" title={ask === 'resign' ? '항복할까요?' : ask === 'reset' ? '새 게임을 시작할까요?' : '대국을 종료할까요?'} onClose={() => setAsk(null)}>
        <p>{ask === 'resign' ? '이 대국은 패배로 기록됩니다.' : '진행 중인 대국은 저장되지 않습니다.'}</p>
        <button type="button" className="ait-primary" onClick={confirmAction}>{ask === 'resign' ? '항복' : ask === 'reset' ? '다시 시작' : '종료'}</button>
        <button type="button" className="ait-text-action" onClick={() => setAsk(null)}>계속 두기</button>
      </SheetDialog>
      {snap.resultTitle && (
        <ResultDialog
          title={snap.resultTitle}
          sentence={snap.resultSentence}
          ratingDelta={snap.onlineMatchKind === 'friend' ? null : snap.resultRatingDelta}
          again={resultAgainAction(snap, onPlayAgain)}
          onReview={!snap.isFirstPlayPractice && snap.state.history.length > 0 ? onReview : null}
          onConfirm={onResultConfirm}
        />
      )}
    </div>
  );
}

function TutorialScreen({
  onBack,
  onPractice,
}: {
  onBack: () => void;
  onPractice: () => void;
}) {
  const snap = useGameSnapshot();
  const [intro, setIntro] = useState(true);
  const copy = tutorialIntro('ko');
  const boardRef = useRef<HTMLDivElement>(null);
  const total = snap.tutorialTotal;
  const step = snap.tutorialStep;

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (boardRef.current) game.attachBoard(boardRef.current);
    return () => game.detachBoard();
  }, [intro]);

  useEffect(() => {
    const onResize = () => game.refreshBoardLayout();
    window.addEventListener('resize', onResize);
    const wrap = boardRef.current?.parentElement;
    const ro =
      wrap && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (wrap && ro) ro.observe(wrap);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [intro]);

  if (intro) return (
    <div className="ait-screen ait-tutorial" key="intro">
      <ScreenNav title="튜토리얼" onBack={onBack} />
      <div className="ait-screen-body ait-tutorial-intro">
        <h3>{copy.title}</h3>
        <p>{copy.description}</p>
        <div className="ait-tutorial-pieces" aria-hidden="true">
          <figure><img src={blackKingUrl} alt="" /><figcaption>{copy.king}</figcaption></figure>
          <figure><img src={blackGuardUrl} alt="" /><figcaption>{copy.guard}</figcaption></figure>
        </div>
        {copy.sections.map((section) => <section key={section.title}><h4>{section.title}</h4><p>{section.body}</p></section>)}
        <Button size="large" display="block" onClick={() => setIntro(false)}>{copy.start}</Button>
      </div>
    </div>
  );
  return (
    <div className="ait-screen ait-tutorial" key="lessons">
      <ScreenNav title="튜토리얼" onBack={() => step === 1 && !snap.tutorialFinished ? setIntro(true) : onBack()} />
      <div className="ait-screen-body ait-tutorial-body">
        {!snap.tutorialFinished && <p className="ait-tutorial-count"><strong>{step}</strong> / {total}</p>}
        <h3 className="ait-tutorial-title">{snap.tutorialTitle}</h3>
        {snap.tutorialCoach && <p className="ait-tutorial-copy">{snap.tutorialCoach}</p>}
        <div className="ait-board-wrap ait-tutorial-board">
          <div ref={boardRef} className="ait-board" />
        </div>
        {!snap.tutorialFinished ? (
          <>
            <div className="ait-tutorial-progress" aria-label={`레슨 ${step} / ${total}`}>
              {Array.from({ length: total }, (_, index) => (
                <span
                  key={index}
                  className={index === step - 1 ? 'is-active' : index < step - 1 ? 'is-done' : ''}
                />
              ))}
            </div>
            <div className="ait-hint-panel" aria-live="polite">
              <span>지금 할 일 ☝</span>
              <strong>{snap.tutorialHint}</strong>
            </div>
          </>
        ) : (
          <div className="ait-tutorial-actions">
            <Button size="large" display="block" onClick={onPractice}>
              컴퓨터로 연습하기
            </Button>
            <button type="button" className="ait-text-action" onClick={onBack}>홈으로</button>
          </div>
        )}
      </div>
    </div>
  );
}

function MongjinApp() {
  const snap = useGameSnapshot();
  const [tournamentSession] = useState(() => new TournamentSession());
  const tournamentState = useSyncExternalStore(tournamentSession.subscribe, tournamentSession.getState, tournamentSession.getState);
  const shellRef = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [profileName, setProfileName] = useState('');
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [tournamentTarget, setTournamentTarget] = useState<string | null>(null);
  const [tournamentIntent, setTournamentIntent] = useState<TournamentEntryIntent>('view');
  const inbox = useInbox(storedPlayerId());
  const previousScreen = useRef<Screen>('home');
  const expandedTournamentMatch = useRef<string | null>(null);
  useEffect(() => {
    tournamentSession.bindDocument(document, window);
    const timer = window.setInterval(() => tournamentSession.tick(), 250);
    return () => { window.clearInterval(timer); tournamentSession.dispose(); };
  }, [tournamentSession]);
  useEffect(() => {
    if (screen === 'tournament') tournamentSession.attach(tournamentTarget, tournamentIntent);
    else tournamentSession.detach();
  }, [screen, tournamentTarget, tournamentIntent, tournamentSession]);
  useEffect(() => {
    const snapshot = tournamentState.snapshot;
    const matchId = snapshot?.match?.id;
    if (!matchId || !snapshot?.config || !['preparing', 'countdown', 'playing'].includes(snapshot.status) || expandedTournamentMatch.current === matchId) return;
    if (snap.onlineMatchKind === 'friend' && snap.onlineOpponent) {
      expandedTournamentMatch.current = matchId;
      return;
    }
    expandedTournamentMatch.current = matchId;
    setTournamentIntent('view');
    setTournamentTarget(snapshot.config.id);
    setScreen('tournament');
  }, [tournamentState.snapshot?.status, tournamentState.snapshot?.match?.id, tournamentState.snapshot?.config?.id, snap.onlineMatchKind, snap.onlineOpponent]);
  useEffect(() => {
    // 대회에서 돌아오면 결과 알림이 도착했을 수 있으니 한 번 새로 불러온다.
    if (previousScreen.current === 'tournament' && screen !== 'tournament') void inbox.refresh();
    previousScreen.current = screen;
  }, [screen, inbox.refresh]);
  const [setupDifficulty, setSetupDifficulty] = useState<AiDifficulty>(() => loadAiSetup().difficulty);
  const [setupColor, setSetupColor] = useState<HumanColorChoice>(() => loadAiSetup().color);
  useEffect(() => { saveAiSetup({ difficulty: setupDifficulty, color: setupColor }); }, [setupDifficulty, setupColor]);
  const matchStarted = useRef(false);
  const interstitialAd = useGameInterstitialAd(screen === 'game' && !snap.isFirstPlayPractice);

  const tournamentMatch = tournamentState.snapshot?.match;
  const tournamentActive = Boolean(tournamentMatch
    && ['preparing', 'countdown', 'playing'].includes(tournamentState.snapshot?.status ?? '')
    && ['preparing', 'countdown', 'playing'].includes(tournamentMatch.status));
  const onlineRoomActive = Boolean(snap.onlineRoomId && snap.onlineSide !== null && snap.onlineOpponent !== null && !snap.onlineWaiting && !snap.resultTitle);
  const localGameActive = (screen === 'game' || (screen === 'first-play' && snap.isFirstPlayPractice)) && !snap.resultTitle;

  useLayoutEffect(() => {
    game.setActivePlay(localGameActive || onlineRoomActive || tournamentActive);
  }, [localGameActive, onlineRoomActive, tournamentActive]);

  const presenceScreen = !['match', 'friend', 'game', 'tournament'].includes(screen);
  useEffect(() => {
    if (presenceScreen && snap.profile && !snap.onlineLoggedOut) void game.connectForPresence();
  }, [presenceScreen, snap.profile?.playerId, snap.onlineLoggedOut]);

  useEffect(() => {
    game.setMode('local');
    game.init({ fetchProfile: true });
    return () => game.destroy();
  }, []);

  // 공유·홍보 링크로 열렸다면 그 대회 정보 화면만 연다. 신청이나 입장은 사용자가 버튼을 눌러야 한다.
  useEffect(() => {
    const launched = launchTournamentId();
    if (launched) {
      setTournamentIntent('view');
      setTournamentTarget(launched);
      setScreen('tournament');
    }
  }, []);

  useEffect(() => {
    if (snap.visibleProfile && !profileName) setProfileName(snap.visibleProfile.name);
  }, [snap.visibleProfile, profileName]);

  useEffect(() => {
    if (screen === 'tutorial') game.enterTutorial();
  }, [screen]);

  useEffect(() => {
    if (screen === 'match' && (snap.onlineSide || snap.onlineOpponent?.isBot)) setScreen('game');
  }, [screen, snap.onlineSide, snap.onlineOpponent]);

  useEffect(() => {
    if (screen !== 'game' && snap.onlineMatchKind === 'friend' && snap.onlineOpponent && !snap.resultTitle) {
      setScreen('game');
    }
  }, [screen, snap.onlineMatchKind, snap.onlineOpponent, snap.resultTitle]);

  useEffect(() => {
    if (screen === 'game' && snap.promotionEvidence) {
      void recordCompletedGameForPromotions(snap.promotionEvidence);
    }
  }, [screen, snap.promotionEvidence]);

  const leaveToMenu = () => {
    matchStarted.current = false;
    game.detachBoard();
    if (snap.onlineWaiting) {
      if (snap.onlineMatchKind === 'friend') game.cancelFriendRoom();
      else game.cancelRandomMatch();
    }
    game.setMode('local');
    setScreen('home');
  };

  const leaveFinishedGame = () => {
    if (!snap.resultTitle) return;
    if (!snap.isFirstPlayPractice) interstitialAd.showAfterGame();
    leaveToMenu();
  };

  /** 끝난 대국을 복기 화면으로 연다. 광고 규칙은 홈으로 나갈 때와 같다. */
  const reviewFinishedGame = () => {
    if (!snap.resultTitle || snap.state.history.length === 0) return;
    const mode = snap.settings.mode;
    const target: ReviewTarget = { history: [...snap.state.history], mode: mode === 'ai' || mode === 'local' ? mode : 'online' };
    if (!snap.isFirstPlayPractice) interstitialAd.showAfterGame();
    leaveToMenu();
    setReviewTarget(target);
    setScreen('review');
  };

  /** 결과 화면에서 같은 종류의 대국을 바로 다시 시작한다. 광고 규칙은 홈으로 나갈 때와 같다. */
  const playAgainAfterResult = () => {
    if (!snap.resultTitle) return;
    const mode = snap.settings.mode;
    if (!snap.isFirstPlayPractice) interstitialAd.showAfterGame();
    leaveToMenu();
    if (mode === 'online') startOnline();
    else if (mode === 'ai') startAi();
    else startLocal();
  };

  const closeTutorial = () => {
    game.exitTutorial();
    setScreen('home');
  };

  const practiceFromTutorial = () => {
    game.exitTutorial();
    setSetupDifficulty('easy');
    setSetupColor('BLACK');
    setScreen('setup');
  };

  const startLocal = () => {
    game.setMode('local');
    game.reset();
    setScreen('game');
  };

  const startAi = () => {
    game.setAiDifficulty(setupDifficulty);
    game.setHumanColor(setupColor);
    game.setMode('ai');
    setScreen('game');
  };

  const startOnline = () => {
    matchStarted.current = false;
    game.setMode('online');
    setScreen('match');
  };

  const startFirstPlay = () => {
    game.startFirstPlay();
    setScreen('first-play');
  };

  const startFriend = () => {
    matchStarted.current = false;
    game.setMode('online');
    setScreen('friend');
  };

  const startMatchmaking = () => {
    matchStarted.current = true;
    game.startRandomMatch();
  };

  useEffect(() => {
    if (screen !== 'match') return;
    if (matchStarted.current) return;
    startMatchmaking();
  }, [screen]);

  const profileLabel = snap.visibleProfile?.name ?? '나그네';
  const rankSuffix = snap.rankInfo ? `${snap.rankInfo.rank}위, ` : '';
  const profileMeta = snap.visibleProfile
    ? `${rankSuffix}${snap.visibleProfile.rating}점, ${snap.visibleProfile.wins}승`
    : '기록을 준비하는 중';

  return (
    <div ref={shellRef} className="ait-shell">
            <div className="ait-main-content">
      {(screen === 'home' || screen === 'setup' || screen === 'friend') && (
        <HomeScreen
          onSelect={(mode) => {
            if (mode === 'ai') setScreen('setup');
            else if (mode === 'local') startLocal();
            else startOnline();
          }}
          onProfile={() => setScreen('profile')}
          onInbox={() => setScreen('inbox')}
          unreadCount={inbox.state.unread}
          onRanking={() => { setScreen('ranking'); void game.refreshProfile(); }}
          onTutorial={() => setScreen('tutorial')}
          onFriend={startFriend}
          profileName={profileLabel}
          profileMeta={profileMeta}
          needsFirstPlay={snap.needsFirstPlay}
          onFirstPlay={startFirstPlay}
        />
      )}
      {screen === 'tournament' && <TournamentScreen session={tournamentSession} onBack={() => { setTournamentTarget(null); setScreen('home'); }} />}
      {screen === 'inbox' && (
        <InboxScreen
          state={inbox.state}
          onRefresh={inbox.refresh}
          onMarkRead={inbox.markRead}
          onBack={() => setScreen('home')}
          onOpenTournament={(tournamentId) => { setTournamentIntent('view'); setTournamentTarget(tournamentId); setScreen('tournament'); }}
        />
      )}
      {screen === 'ranking' && <RankingScreen
        onBack={() => setScreen('home')}
        me={snap.rankInfo && snap.visibleProfile ? { ...snap.visibleProfile, rank: snap.rankInfo.rank, playerId: snap.profile?.playerId ?? storedPlayerId() ?? undefined } : null}
        myPlayerId={snap.profile?.playerId ?? storedPlayerId()}
        snap={snap}
        onInvite={playerId => game.sendInvitation(playerId)}
      />}
      {screen === 'setup' && <SheetDialog open title="컴퓨터 대전" onClose={() => setScreen('home')}>
        <SetupSheetBody
          difficulty={setupDifficulty}
          color={setupColor}
          onDifficulty={setSetupDifficulty}
          onColor={setSetupColor}
          onStart={startAi}
        />
      </SheetDialog>}
      {screen === 'match' && (
        <MatchScreen
          onBack={leaveToMenu}
          onRetry={startMatchmaking}
          onRelogin={() => {
            void game.retryTossLogin().then((ok) => {
              if (ok) startMatchmaking();
            });
          }}
        />
      )}
      {screen === 'friend' && <SheetDialog open title="친구 대전" onClose={leaveToMenu}>
        <FriendSheetBody
          snap={snap}
          onCreate={() => void game.createRoom()}
          onJoin={(code) => void game.joinRoom(code)}
        />
      </SheetDialog>}
      {screen === 'game' && <GameScreen onLeave={leaveToMenu} onResultConfirm={leaveFinishedGame} onPlayAgain={playAgainAfterResult} onReview={reviewFinishedGame} />}
      {screen === 'review' && reviewTarget && (
        <ReviewScreen
          target={reviewTarget}
          onBack={() => { setReviewTarget(null); setScreen('home'); }}
          onPlayAgain={() => {
            const mode = reviewTarget.mode;
            setReviewTarget(null);
            if (mode === 'online') startOnline();
            else if (mode === 'ai') startAi();
            else startLocal();
          }}
        />
      )}
      {screen === 'first-play' && <FirstPlayScreen onLeave={leaveToMenu} onMatch={startOnline} onContinue={() => {
        game.continueFirstPlay();
        setScreen('game');
      }} />}
      {screen === 'profile' && (
        <ProfileScreen
          profile={snap.visibleProfile}
          rank={snap.rankInfo?.rank ?? null}
          profileName={profileName}
          onNameChange={setProfileName}
          onSave={() => game.saveName(profileName)}
          onBack={() => setScreen('home')}
          showOnline={snap.showOnline}
          showOnlinePending={snap.showOnlinePending}
          showOnlineError={snap.showOnlineError}
          onShowOnline={showOnline => game.setOnlineVisibility(showOnline)}
        />
      )}
      {screen === 'tutorial' && (
        <TutorialScreen onBack={closeTutorial} onPractice={practiceFromTutorial} />
      )}
      {snap.toast && (
        <div className="ait-toast" role="status">
          {snap.toast}
        </div>
      )}
      <InvitationDialog
        snap={snap}
        onRespond={(invitationId, accept) => game.respondToInvitation(invitationId, accept)}
        onCancel={invitationId => game.cancelInvitation(invitationId)}
      />
      </div>
    </div>
  );
}

export function App() {
  return (
    <TDSMobileAITProvider brandPrimaryColor="#315f89">
      <ErrorBoundary>
        <MongjinApp />
      </ErrorBoundary>
    </TDSMobileAITProvider>
  );
}
