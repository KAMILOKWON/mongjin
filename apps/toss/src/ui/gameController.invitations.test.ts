import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchInvitation } from '../../../../src/net/invitationProtocol';
import type { OnlineCallbacks } from '../net/online';

const { network } = vi.hoisted(() => ({
  network: {
    callbacks: null as OnlineCallbacks | null,
    currentRoomId: null as string | null,
    disconnect: vi.fn(),
    sendInvitation: vi.fn(async () => undefined),
    respondInvitation: vi.fn(async () => undefined),
    cancelInvitation: vi.fn(async () => undefined),
    prepareAcceptedInvitationMatch: vi.fn(),
    updatePresence: vi.fn(),
    setDocumentVisible: vi.fn(),
  },
}));

vi.mock('../platform/moveSound', () => ({ MoveSound: class { prepare = vi.fn(); play = vi.fn(); dispose = vi.fn(); } }));
vi.mock('../net/online', () => ({
  hasIdentity: () => true,
  hasTossIdentity: () => false,
  storedPlayerId: () => 'p1',
  OnlineClient: class {
    connected = true;
    get currentRoomId() { return network.currentRoomId; }
    disconnect = network.disconnect;
    sendInvitation = network.sendInvitation;
    respondInvitation = network.respondInvitation;
    cancelInvitation = network.cancelInvitation;
    prepareAcceptedInvitationMatch = network.prepareAcceptedInvitationMatch;
    updatePresence = network.updatePresence;
    setDocumentVisible = network.setDocumentVisible;
    createRoom = vi.fn(async () => undefined);
    joinRoom = vi.fn(async () => undefined);
    startMatchmaking = vi.fn(async () => undefined);
    startBotMatch = vi.fn(async () => undefined);
    cancelMatchmaking = vi.fn();
    sendMove = vi.fn();
    checkConnection = vi.fn(async () => undefined);
    requestRematch = vi.fn(() => true);
    constructor(callbacks: OnlineCallbacks) { network.callbacks = callbacks; }
  },
}));
vi.mock('../net/tossLogin', () => ({ loginWithToss: vi.fn(async () => ({ unavailable: true })) }));
vi.mock('../../../../packages/game-ai/src', () => ({
  chooseMove: vi.fn(() => null),
  getBotBrain: vi.fn(() => ({ hintsFor: () => [], onGameEnd: vi.fn() })),
}));

import { GameController } from './gameController';

const invitation: MatchInvitation = {
  id: 'invite-1',
  from: { playerId: 'p2', name: '상대', rating: 1210 },
  to: { playerId: 'p1', name: '나', rating: 1200 },
  expiresAt: Date.now() + 30_000,
};
const opponent = { name: '상대', rating: 1210 };

describe('Toss invitation game transitions', () => {
  let game: GameController;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    network.currentRoomId = null;
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    game = new GameController();
    game.setMode('online');
    network.disconnect.mockClear();
    await game.createRoom();
    network.callbacks!.onJoined('WAIT01', 'BLACK');
    network.currentRoomId = 'WAIT01';
  });

  afterEach(() => {
    if (game) game.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps an empty friend-code room invite-eligible and preserves it on decline', () => {
    expect(game.getSnapshot()).toMatchObject({ onlineSide: 'BLACK', onlineWaiting: true, onlineOpponent: null });
    network.callbacks!.onInvitation!(invitation, 'incoming');
    expect(game.getSnapshot().pendingInvitation?.id).toBe(invitation.id);

    game.respondToInvitation(invitation.id, false);
    network.callbacks!.onInvitationClosed!(invitation.id, 'declined');

    expect(network.respondInvitation).toHaveBeenCalledWith(invitation.id, false);
    expect(network.disconnect).not.toHaveBeenCalled();
    expect(game.getSnapshot()).toMatchObject({ onlineRoomId: 'WAIT01', onlineSide: 'BLACK', onlineWaiting: true });
  });

  it('accepts from an empty friend-code room and starts the invited friend match', () => {
    network.callbacks!.onInvitation!(invitation, 'incoming');
    game.respondToInvitation(invitation.id, true);
    network.callbacks!.onInvitationClosed!(invitation.id, 'accepted');
    network.currentRoomId = 'FRIEND2';
    network.callbacks!.onMatchFound('FRIEND2', 'WHITE', opponent, 'friend');

    expect(network.respondInvitation).toHaveBeenCalledWith(invitation.id, true);
    expect(network.prepareAcceptedInvitationMatch).toHaveBeenCalledTimes(1);
    expect(game.getSnapshot()).toMatchObject({
      onlineRoomId: 'FRIEND2', onlineSide: 'WHITE', onlineWaiting: false,
      onlineOpponent: opponent, onlineMatchKind: 'friend', pendingInvitation: null,
    });
  });

  it('does not reset a friend match when MATCH_FOUND arrives before accepted closure', () => {
    network.callbacks!.onInvitation!(invitation, 'incoming');
    game.respondToInvitation(invitation.id, true);
    network.currentRoomId = 'FRIEND3';
    network.callbacks!.onMatchFound('FRIEND3', 'WHITE', opponent, 'friend');
    const started = game.getSnapshot();
    network.callbacks!.onInvitationClosed!(invitation.id, 'accepted');

    expect(game.getSnapshot().state).toBe(started.state);
    expect(game.getSnapshot()).toMatchObject({
      onlineRoomId: 'FRIEND3', onlineSide: 'WHITE', onlineWaiting: false,
      onlineOpponent: opponent, pendingInvitation: null,
    });
    expect(network.prepareAcceptedInvitationMatch).not.toHaveBeenCalled();
  });

  it('rechecks local busy state for incoming invites and acceptance', () => {
    game.setActivePlay(true);
    network.callbacks!.onInvitation!(invitation, 'incoming');
    expect(game.getSnapshot().pendingInvitation).toBeNull();
    expect(network.respondInvitation).toHaveBeenCalledWith(invitation.id, false);

    game.setActivePlay(false);
    const next = { ...invitation, id: 'invite-2' };
    network.callbacks!.onInvitation!(next, 'incoming');
    game.setActivePlay(true);
    game.respondToInvitation(next.id, true);
    expect(game.getSnapshot().invitationError).toBe('BUSY');
    expect(network.respondInvitation).toHaveBeenLastCalledWith(next.id, false);
  });

  it('guards self, busy, and already-pending outgoing invitations', () => {
    game.sendInvitation('p1');
    expect(game.getSnapshot().invitationError).toBe('SELF_INVITE');
    game.setActivePlay(true);
    game.sendInvitation('p2');
    expect(game.getSnapshot().invitationError).toBe('BUSY');
    game.setActivePlay(false);
    network.callbacks!.onInvitation!(invitation, 'incoming');
    game.sendInvitation('p3');
    expect(game.getSnapshot().invitationError).toBe('PENDING');
    expect(network.sendInvitation).not.toHaveBeenCalled();
  });

  it('rejects acceptance while the document is in the background', () => {
    network.callbacks!.onInvitation!(invitation, 'incoming');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    game.respondToInvitation(invitation.id, true);
    expect(game.getSnapshot().invitationError).toBe('UNAVAILABLE');
    expect(network.respondInvitation).toHaveBeenCalledWith(invitation.id, false);
  });
});
