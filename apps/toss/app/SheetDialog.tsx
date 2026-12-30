import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { AppIcon } from './Brand';
import { useCopy } from './copy';

export function SheetDialog({ open, title, onClose, children, kind = 'sheet', dismissible = true, className }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode;
  kind?: 'sheet' | 'dialog'; dismissible?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useId();
  const dragY = useRef<{ id: number; y: number } | null>(null);
  const copy = useCopy();
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    const viewport = window.visualViewport;
    const fit = () => {
      dialog.style.maxHeight = `${(viewport?.height ?? window.innerHeight) * .88}px`;
      dialog.style.bottom = `${Math.max(0, window.innerHeight - (viewport?.height ?? window.innerHeight) - (viewport?.offsetTop ?? 0))}px`;
      if (kind === 'dialog') dialog.style.top = `${viewport?.offsetTop ?? 0}px`;
    };
    fit();
    if (!dialog.open) dialog.showModal();
    heading.current?.focus();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => { viewport?.removeEventListener('resize', fit); viewport?.removeEventListener('scroll', fit); dialog.close(); if (opener?.isConnected) opener.focus(); };
  }, [open, kind]);
  return <dialog ref={ref} className={`${kind === 'sheet' ? 'ait-sheet opus-sheet' : 'ait-result-dialog opus-dialog'}${className ? ` ${className}` : ''}`} aria-labelledby={titleId}
    data-waiting-protected onCancel={event => { event.preventDefault(); if (dismissible) closeRef.current(); }}
    onClick={event => {
      if (!dismissible || kind !== 'sheet' || event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeRef.current();
    }}>
    <header className="ait-sheet-head" onPointerDown={event => {
      if (kind !== 'sheet' || !dismissible || (event.target as HTMLElement).closest('button')) return;
      dragY.current = { id: event.pointerId, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerCancel={() => { dragY.current = null; }}
      onPointerUp={event => { if (dragY.current?.id === event.pointerId && event.clientY - dragY.current.y > 48) closeRef.current(); dragY.current = null; }}>
      <h2 ref={heading} id={titleId} tabIndex={-1}>{title}</h2>
      {kind === 'sheet' && <button type="button" className="ait-icon" onClick={onClose} disabled={!dismissible} aria-label={copy.close}><AppIcon name="close" /></button>}
    </header>
    <div className="ait-sheet-body">{children}</div>
  </dialog>;
}
