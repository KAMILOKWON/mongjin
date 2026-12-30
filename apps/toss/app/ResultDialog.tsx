import { useId, useLayoutEffect, useRef } from 'react';
import { Button } from '@toss/tds-mobile';

export interface ResultAgainAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** 재대결처럼 결과 화면을 연 채로 상대의 응답을 기다리는 동작이면 true */
  keepOpen?: boolean;
}

/** Match the mobile result card while keeping the completed board behind it. */
export function ResultDialog({ title, sentence, ratingDelta, again, onReview, onConfirm }: {
  title: string;
  sentence: string | null;
  /** 이번 판의 점수 변화. 없으면 표시하지 않는다. */
  ratingDelta?: number | null;
  again?: ResultAgainAction | null;
  /** 끝난 대국을 복기 화면으로 연다. 없으면 버튼을 숨긴다. */
  onReview?: (() => void) | null;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  const titleId = useId();
  const sentenceId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const finish = (action: () => void) => {
    if (confirmed.current) return;
    confirmed.current = true;
    // Dismiss the result before an interstitial can cover the game.
    dialogRef.current?.close();
    action();
  };
  const confirm = () => finish(onConfirm);
  const playAgain = () => {
    if (!again || again.disabled) return;
    if (again.keepOpen) again.onClick();
    else finish(again.onClick);
  };

  const deltaLabel = typeof ratingDelta === 'number'
    ? `${ratingDelta > 0 ? '+' : ratingDelta < 0 ? '−' : '±'}${Math.abs(ratingDelta).toLocaleString('ko')}점`
    : null;

  return (
    <dialog
      ref={dialogRef}
      className="ait-result-dialog" data-waiting-protected
      aria-labelledby={titleId}
      aria-describedby={sentence ? sentenceId : undefined}
      onCancel={(event) => { event.preventDefault(); confirm(); }}
    >
      <h2 id={titleId}>{title}</h2>
      {sentence && <p id={sentenceId}>{sentence}</p>}
      {deltaLabel && (
        <p className={`ait-result-delta${ratingDelta! > 0 ? ' is-up' : ratingDelta! < 0 ? ' is-down' : ''}`}>{deltaLabel}</p>
      )}
      <div className="ait-result-dialog-action">
        {again && <Button size="large" display="block" autoFocus disabled={again.disabled} onClick={playAgain}>{again.label}</Button>}
        {onReview && <button type="button" className="ait-text-action" onClick={() => finish(onReview)}>복기</button>}
        {again ? (
          <button type="button" className="ait-result-home" onClick={confirm}>홈으로</button>
        ) : (
          <Button size="large" display="block" autoFocus={!again} onClick={confirm}>홈으로</Button>
        )}
      </div>
    </dialog>
  );
}
