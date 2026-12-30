import type {
  TournamentMatchView,
  TournamentNextEvent,
  TournamentPublicStatus,
  TournamentSnapshot,
} from '../../../src/net/tournamentProtocol';

export const schedule = (time: number) => new Date(time).toLocaleString('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const timeOfDay = (time: number) => new Date(time).toLocaleTimeString('ko-KR', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const clock = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

/** 점수는 0에서 시작하고 마이너스가 될 수 있다. 소수는 한 자리까지만 보여준다. */
export function formatPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return String(rounded === 0 ? 0 : rounded);
}

export function formatDelta(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return '0';
}

export interface CoverInfo {
  /** 대회와 단계가 바뀌면 닫아 둔 안내를 다시 보여주기 위한 키 */
  key: string;
  eyebrow: string;
  title: string;
  schedule: string;
  detail: string | null;
  action: string;
  tournamentId: string;
}

function sameEvent(status: TournamentPublicStatus): TournamentNextEvent | null {
  return status.config ?? status.nextTournament;
}

/** 홈 대국판 위 안내창에 보일 내용. 보여줄 대회가 없으면 null. */
export function describeCover(status: TournamentPublicStatus | null): CoverInfo | null {
  if (!status) return null;
  const event = sameEvent(status);
  if (!event) return null;
  const range = `${schedule(event.startsAt)} ~ ${timeOfDay(event.endsAt)}`;
  const base = { key: `${event.id}:${status.phase}`, title: event.title, schedule: range, tournamentId: event.id };
  const next = status.nextTournament && status.nextTournament.id !== event.id
    ? `다음 대회 ${schedule(status.nextTournament.startsAt)}`
    : null;
  switch (status.phase) {
    case 'recruiting':
      return {
        ...base,
        eyebrow: '참가 신청 중',
        detail: status.config
          ? `신청 ${status.registrationCount}명\n최소 ${status.config.minimumParticipants}명`
        : `신청 ${status.registrationCount}명`,
        // 표지는 대회 정보 화면만 연다. 신청은 그 화면의 참가 신청 버튼으로 한다.
        action: '대회 보기',
      };
    case 'confirmed':
      return { ...base, eyebrow: '개최 확정', detail: `신청 ${status.registrationCount}명`, action: '대회 보기' };
    case 'cancelled':
      return { ...base, eyebrow: '취소됨', detail: next, action: '대회 보기' };
    case 'active':
      return { ...base, eyebrow: '진행 중', detail: `종료 ${timeOfDay(event.endsAt)}`, action: '대회 입장' };
    case 'finishing':
      return { ...base, eyebrow: '마무리 중', detail: null, action: '순위 보기' };
    case 'finished':
      return { ...base, eyebrow: '종료', detail: next, action: '최종 순위' };
    case 'scheduled':
    case 'disabled':
      return { ...base, eyebrow: '예정', detail: null, action: '일정 보기' };
    default:
      return null;
  }
}

export type LobbyPrimary = 'register' | 'join' | 'closed' | 'unavailable' | null;

export interface LobbyActions {
  primary: LobbyPrimary;
  canUnregister: boolean;
}

/** 로비에서 보여줄 참가 동작. 신청(REGISTER)과 입장(JOIN)을 구분한다. */
export function lobbyActions(snapshot: TournamentSnapshot, serverNow: number): LobbyActions {
  const config = snapshot.config;
  if (!config) return { primary: null, canUnregister: false };
  const registrationOpen = serverNow < config.registrationEndsAt;
  const registered = snapshot.registered;
  switch (snapshot.phase) {
    case 'recruiting':
    case 'confirmed':
      if (!snapshot.eligible) return { primary: 'unavailable', canUnregister: false };
      return {
        primary: registered ? null : registrationOpen ? 'register' : 'closed',
        canUnregister: registered && registrationOpen,
      };
    case 'active':
      if (snapshot.status !== 'idle') return { primary: null, canUnregister: false };
      if (!snapshot.eligible) return { primary: 'unavailable', canUnregister: false };
      return {
        // 서버가 진행 중인 대회의 입장(JOIN)에서 늦은 신청을 자동으로 처리하므로 신청 여부와 관계없이 바로 입장한다.
        primary: 'join',
        canUnregister: false,
      };
    default:
      return { primary: null, canUnregister: false };
  }
}

/** 서버 카운트다운이 끝나기 전에는 수를 둘 수 없다. */
export function canPlayMove(snapshot: TournamentSnapshot | null, serverNow: number): boolean {
  const match = snapshot?.match;
  if (!snapshot || !match || snapshot.status !== 'playing' || match.status !== 'playing') return false;
  return match.startsAt === null || serverNow >= match.startsAt;
}

export type PracticeRecordKind = 'completed' | 'interrupted' | 'resign';

/** 완료 기록은 판마다 한 번, 중단·기권 기록은 수가 늘어날 때마다 한 번씩 보낸다. 중단이 완료를 막지 않는다. */
export function practiceRecordKey(practiceId: string, reason: PracticeRecordKind, moveCount: number): string {
  return reason === 'completed' ? `${practiceId}:completed` : `${practiceId}:${reason}:${moveCount}`;
}

export function countdownSeconds(match: TournamentMatchView | null | undefined, serverNow: number): number | null {
  if (!match || match.status !== 'countdown' || match.startsAt === null) return null;
  return Math.max(0, Math.ceil((match.startsAt - serverNow) / 1000));
}

export function turnSeconds(match: TournamentMatchView | null | undefined, serverNow: number): number | null {
  if (!match || match.status !== 'playing' || match.turnDeadline === null) return null;
  return Math.max(0, Math.ceil((match.turnDeadline - serverNow) / 1000));
}

export function isWaitingStatus(status: TournamentSnapshot['status'] | null | undefined): boolean {
  return status === 'queued' || status === 'preparing' || status === 'countdown';
}

/** 서버가 알려 준 대기 시작 시각으로 센 경과 시간(밀리초). 시작 시각이 없으면 null. */
export function queueElapsedMs(snapshot: TournamentSnapshot | null | undefined, serverNow: number): number | null {
  if (!snapshot || snapshot.status !== 'queued' || snapshot.queuedAt === null) return null;
  return Math.max(0, serverNow - snapshot.queuedAt);
}

/* ─── 앱 전체 대기 알약: 화면 안에서만 움직이는 오버레이 배치 ─────────────── */

export interface PillSize { width: number; height: number }
/** 안전 영역을 뺀 사용 가능 영역(오버레이 층 기준 좌표). */
export interface PillBounds { left: number; top: number; right: number; bottom: number; bandHeight?: number }
export interface PillPlacement { x: number; y: number }
export type PillEdge = 'left' | 'right';

export const PILL_MARGIN = 8;
/** 알약이 세로로 움직일 수 있는 위쪽 띠의 높이. 보드와 주요 행동 영역 아래로는 내려가지 않는다. */
export const PILL_BAND = 72;
export const PILL_CIRCLE = 44;
export const PILL_EDGE_SNAP = 28;
export const PILL_DRAG_THRESHOLD = 6;

export function pillRange(size: PillSize, bounds: PillBounds, margin = PILL_MARGIN, band = PILL_BAND) {
  const minX = bounds.left + margin;
  const maxX = Math.max(minX, bounds.right - margin - size.width);
  const minY = bounds.top + margin;
  const maxY = Math.max(minY, Math.min(bounds.bottom - margin - size.height, bounds.top + margin + (bounds.bandHeight ?? band) - size.height));
  return { minX, maxX, minY, maxY };
}

export function clampPill(position: PillPlacement, size: PillSize, bounds: PillBounds): PillPlacement {
  const range = pillRange(size, bounds);
  return {
    x: Math.min(range.maxX, Math.max(range.minX, position.x)),
    y: Math.min(range.maxY, Math.max(range.minY, position.y)),
  };
}

/** 처음 위치: 위쪽 가운데. */
export function defaultPillPlacement(size: PillSize, bounds: PillBounds): PillPlacement {
  const range = pillRange(size, bounds);
  return clampPill({ x: (bounds.left + bounds.right - size.width) / 2, y: range.minY }, size, bounds);
}

/** 놓은 위치가 좌우 가장자리에 가까우면 붙일 가장자리를 돌려준다. */
export function nearestPillEdge(position: PillPlacement, size: PillSize, bounds: PillBounds, threshold = PILL_EDGE_SNAP): PillEdge | null {
  const range = pillRange(size, bounds);
  const toLeft = position.x - range.minX;
  const toRight = range.maxX - position.x;
  if (toLeft <= threshold && toLeft <= toRight) return 'left';
  if (toRight <= threshold) return 'right';
  return null;
}

/** 매칭된 알림은 드래그가 끝나도 복귀 행동을 펼쳐 둔다. 일반 대기만 가장자리에 접힌다. */
export function pillDropEdge(
  status: TournamentSnapshot['status'], position: PillPlacement, size: PillSize, bounds: PillBounds,
  collapsedEdge: PillEdge | null = null,
): PillEdge | null {
  if (status !== 'queued') return null;
  return collapsedEdge ?? nearestPillEdge(position, size, bounds);
}

/** 가장자리에 붙은 위치. 원형 전체가 사용 가능 영역 안에 남는다. */
export function dockedPillPlacement(edge: PillEdge, y: number, size: PillSize, bounds: PillBounds): PillPlacement {
  const range = pillRange(size, bounds);
  return clampPill({ x: edge === 'left' ? range.minX : range.maxX, y }, size, bounds);
}

export function isPillDrag(dx: number, dy: number, threshold = PILL_DRAG_THRESHOLD): boolean {
  return Math.hypot(dx, dy) > threshold;
}

export interface PillRect { left: number; top: number; right: number; bottom: number }
export function pillOverlaps(position: PillPlacement, size: PillSize, rect: PillRect): boolean {
  return position.x < rect.right && position.x + size.width > rect.left && position.y < rect.bottom && position.y + size.height > rect.top;
}

/** 보호 영역 경계에서 유한 후보를 만들어 가장 가까운 안전 위치를 고른다. */
export function safePillPlacement(position: PillPlacement, size: PillSize, safe: PillRect, protectedRects: PillRect[]): PillPlacement | null {
  const left = safe.left + PILL_MARGIN;
  const right = safe.right - PILL_MARGIN - size.width;
  const top = safe.top + PILL_MARGIN;
  const bottom = safe.bottom - PILL_MARGIN - size.height;
  if (right < left || bottom < top) return null;
  const xs = [left, right, Math.max(left, Math.min(right, position.x)), ...protectedRects.flatMap(rect => [rect.left - size.width - PILL_MARGIN, rect.right + PILL_MARGIN])];
  const ys = [top, bottom, Math.max(top, Math.min(bottom, position.y)), ...protectedRects.flatMap(rect => [rect.top - size.height - PILL_MARGIN, rect.bottom + PILL_MARGIN])];
  const candidates = xs.flatMap(x => ys.map(y => ({ x, y }))).filter(point => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom && !protectedRects.some(rect => pillOverlaps(point, size, rect)));
  candidates.sort((a, b) => Math.hypot(a.x - position.x, a.y - position.y) - Math.hypot(b.x - position.x, b.y - position.y));
  return candidates[0] ?? null;
}


export interface PillLayout { mode: 'dock' | 'float' | 'circle'; position: PillPlacement | null }
export interface PillGeometry {
  safe: PillRect; protectedRects: PillRect[]; anchor: PillRect | null; scrollRect: PillRect | null;
  page: string; font: string;
}
export type PillGeometryEvent = 'geometry' | 'viewport' | 'route' | 'font' | 'drop' | 'mode' | 'timer';
export function reconcilePillLayout(current: PillLayout, next: PillLayout): PillLayout {
  return current.mode === next.mode && current.position?.x === next.position?.x && current.position?.y === next.position?.y ? current : next;
}
const rectChanged = (a: PillRect | null, b: PillRect | null): boolean => {
  if (!a || !b) return a !== b;
  return (['left', 'top', 'right', 'bottom'] as const).some(key => Math.abs(a[key] - b[key]) > 4);
};
/** Timer/content measurements cannot move a circle. Small geometry noise is ignored. */
export function shouldRepositionPill(previous: PillGeometry | null, next: PillGeometry, event: PillGeometryEvent): boolean {
  if (event === 'timer') return false;
  if (!previous || event !== 'geometry') return true;
  return previous.page !== next.page || previous.font !== next.font || rectChanged(previous.safe, next.safe)
    || rectChanged(previous.anchor, next.anchor) || rectChanged(previous.scrollRect, next.scrollRect)
    || previous.protectedRects.length !== next.protectedRects.length
    || next.protectedRects.some((rect, index) => rectChanged(previous.protectedRects[index], rect));
}
const fits = (point: PillPlacement, size: PillSize, safe: PillRect, protectedRects: PillRect[]): boolean =>
  point.x >= safe.left && point.y >= safe.top && point.x + size.width <= safe.right && point.y + size.height <= safe.bottom
    && !protectedRects.some(rect => pillOverlaps(point, size, rect));
export function circleAnchor(geometry: PillGeometry): PillPlacement | null {
  const { anchor, safe, protectedRects } = geometry;
  if (!anchor || anchor.right - anchor.left < PILL_CIRCLE + 8 || anchor.bottom - anchor.top < PILL_CIRCLE) return null;
  const point = { x: (anchor.left + anchor.right - PILL_CIRCLE) / 2, y: (anchor.top + anchor.bottom - PILL_CIRCLE) / 2 };
  return fits(point, { width: PILL_CIRCLE, height: PILL_CIRCLE }, safe, protectedRects) ? point : null;
}
/** No reservation or other flow value can be returned by this pure circle placement. */
export function circlePlacement(position: PillPlacement | null, geometry: PillGeometry, preferAnchor = false): PillPlacement | null {
  const size = { width: PILL_CIRCLE, height: PILL_CIRCLE };
  const { safe, protectedRects, scrollRect } = geometry;
  if (position && fits(position, size, safe, protectedRects)) return position;
  const anchor = circleAnchor(geometry);
  if (preferAnchor && anchor) return anchor;
  const target = position ?? { x: safe.right - PILL_CIRCLE - 8, y: safe.top + 8 };
  const xs = [safe.left + 8, safe.right - PILL_CIRCLE - 8];
  const ys = [Math.max(safe.top + 8, Math.min(safe.bottom - PILL_CIRCLE - 8, target.y)), safe.top + 8, safe.bottom - PILL_CIRCLE - 8,
    ...protectedRects.flatMap(rect => [rect.top - PILL_CIRCLE - 8, rect.bottom + 8])];
  const candidates = xs.flatMap(x => ys.map(y => ({ x, y }))).filter(point => fits(point, size, safe, protectedRects));
  candidates.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
  if (candidates[0]) return candidates[0];
  if (anchor) return anchor;
  if (!scrollRect) return null;
  const bottom = { x: safe.right - PILL_CIRCLE - 8, y: Math.min(safe.bottom, scrollRect.bottom) - PILL_CIRCLE - 8 };
  return fits(bottom, size, safe, protectedRects) && fits(bottom, size, scrollRect, []) ? bottom : null;
}
export function resolveFloatingPill(current: PillLayout, position: PillPlacement | null, expandedSize: PillSize, geometry: PillGeometry, circle: boolean, matched: boolean): PillLayout {
  if (circle && !matched) return reconcilePillLayout(current, { mode: 'circle', position: circlePlacement(position, geometry, geometry.page === 'home') });
  const wanted = position ?? { x: geometry.safe.right - expandedSize.width - 8, y: geometry.safe.top + 8 };
  const full = safePillPlacement(wanted, expandedSize, geometry.safe, geometry.protectedRects);
  if (full) return reconcilePillLayout(current, { mode: 'float', position: full });
  return reconcilePillLayout(current, { mode: matched ? 'float' : 'circle', position: matched ? null : circlePlacement(position, geometry, geometry.page === 'home') });
}
/** Dragging an existing circle never expands it, even away from an edge. */
export function pillDropMode(wasCircle: boolean, matched: boolean, nearDock: boolean, atEdge: boolean): PillLayout['mode'] {
  if (matched) return nearDock ? 'dock' : 'float';
  if (wasCircle) return 'circle';
  return nearDock ? 'dock' : atEdge ? 'circle' : 'float';
}
/** Full content size, not the 44px circle measurement, decides the tap action. */
export function circlePillAction(position: PillPlacement, expandedSize: PillSize, safe: PillRect, protectedRects: PillRect[], dockPosition: PillPlacement | null): { action: 'expand'; mode: 'dock' | 'float'; position: PillPlacement } | { action: 'sheet' } {
  if (dockPosition) return { action: 'expand', mode: 'dock', position: dockPosition };
  const candidate = safePillPlacement(position, expandedSize, safe, protectedRects);
  return candidate ? { action: 'expand', mode: 'float', position: candidate } : { action: 'sheet' };
}
