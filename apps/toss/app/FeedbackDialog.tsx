import { useRef, useState } from 'react';
import { fill, useCopy, type AppCopy } from './copy';
import { useSettings } from './settings';
import { SheetDialog } from './SheetDialog';
import {
  buildPayload,
  createRequestIdManager,
  currentPlayerId,
  feedbackContext,
  feedbackMessageLength,
  FeedbackRequestError,
  limitFeedbackMessage,
  submitFeedback,
  validateFeedbackDraft,
  type FeedbackValidationIssue,
} from './feedback';

function requestErrorText(error: unknown, copy: AppCopy): string {
  if (!(error instanceof FeedbackRequestError)) return copy.networkError;
  if (error.kind === 'timeout') return copy.timeout;
  if (error.kind === 'invalid-response') return copy.invalidResponse;
  if (error.kind === 'http') {
    if (error.status === 400) return copy.requestInvalid;
    if (error.status === 413) return copy.messageLong;
    if (error.status === 429) return copy.tooManyRequests;
    if (error.status === 503) return copy.serviceUnavailable;
  }
  return copy.networkError;
}

function validationText(issue: FeedbackValidationIssue, copy: AppCopy): string {
  return issue === 'message-short' ? copy.messageShort : issue === 'message-long' ? copy.messageLong : copy.emailInvalid;
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const copy = useCopy();
  const { locale } = useSettings();
  const [requestIds] = useState(() => createRequestIdManager());
  const sending = useRef(false);
  const [message, setMessage] = useState('');
  const [replyEmail, setReplyEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [issue, setIssue] = useState<FeedbackValidationIssue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const context = feedbackContext(locale, currentPlayerId());

  const send = async () => {
    if (sending.current) return;
    const draft = { message, replyEmail };
    const found = validateFeedbackDraft(draft);
    if (found) { setIssue(found); setError(null); return; }
    sending.current = true;
    setBusy(true); setIssue(null); setError(null);
    try {
      const requestContext = feedbackContext(locale, currentPlayerId());
      const requestId = requestIds.forDraft({ ...draft, context: requestContext });
      const receipt = await submitFeedback(buildPayload({ ...draft, requestId, context: requestContext }));
      setReceiptId(receipt.receiptId);
    } catch (failure) {
      setError(requestErrorText(failure, copy));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const close = () => { if (!sending.current) onClose(); };
  const messageError = issue === 'message-short' || issue === 'message-long' ? validationText(issue, copy) : null;
  const emailError = issue === 'email-invalid' ? copy.emailInvalid : null;
  const rows: Array<[string, string]> = [
    [copy.fieldAppVersion, context.appVersion],
    [copy.fieldPlatform, context.platform],
    [copy.fieldOsVersion, context.osVersion],
    [copy.fieldLanguage, context.language],
    [copy.fieldPlayerId, context.playerId ?? copy.noPlayerId],
    [copy.fieldScreen, context.screen ?? ''],
  ];

  return <SheetDialog open title={copy.feedbackTitle} onClose={close} dismissible={!busy}>
      {receiptId ? <div className="ait-feedback-done" role="status">
        <strong>{copy.successTitle}</strong>
        <span>{fill(copy.receipt, { receiptId })}</span>
        <button type="button" className="ait-inbox-action" onClick={onClose}>{copy.close}</button>
      </div> : <>
        <label className="ait-field">
          <span>{copy.messageLabel}</span>
          <textarea value={message} rows={6} placeholder={copy.messagePlaceholder} disabled={busy}
            aria-invalid={Boolean(messageError)}
            onChange={(event) => { requestIds.reset(); setMessage(limitFeedbackMessage(event.target.value)); setIssue(null); setError(null); }} />
          <small className={messageError ? 'is-error' : ''} role={messageError ? 'alert' : undefined}>
            {messageError ?? `${feedbackMessageLength(message)}/3000`}
          </small>
        </label>
        <label className="ait-field">
          <span>{copy.emailLabel}</span>
          <input type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" value={replyEmail}
            placeholder={copy.emailPlaceholder} disabled={busy} aria-invalid={Boolean(emailError)}
            onChange={(event) => { requestIds.reset(); setReplyEmail(event.target.value); setIssue(null); setError(null); }} />
          <small className={emailError ? 'is-error' : ''} role={emailError ? 'alert' : undefined}>{emailError ?? copy.emailHelper}</small>
        </label>
        <p className="ait-feedback-note">{copy.disclosure}</p>
        <button type="button" className="ait-text-btn" aria-expanded={details} onClick={() => setDetails((value) => !value)}>
          {details ? copy.previewHide : copy.previewAction}
        </button>
        {details && <dl className="ait-feedback-details">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>}
        {error && <p className="ait-inbox-error" role="alert">{error}</p>}
        <button type="button" className="ait-inbox-action" disabled={busy} aria-busy={busy} onClick={() => { void send(); }}>
          {busy ? copy.sending : copy.submit}
        </button>
      </>}
  </SheetDialog>;
}
