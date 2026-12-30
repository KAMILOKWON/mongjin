import { mkdtempSync, rmSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { initialState, legalMoves } from '../src/core/rules';
import { applyMove } from '../src/core/apply';
import { getResult } from '../src/core/result';
import { FileProfileRepository, PostgresProfileRepository, type ProfileRepository, type StoredProfile } from './profileRepository';
import { RANKED_BOTS, ensureRankedBots, selectRankedBot } from './rankedBots';
import { createRankedBot, chooseOfficialBotMove } from './officialBot';
import { learnBotOpening, learnedOpeningHints, type BotLearningGame } from './rankedBotLearning';
import { buildLeaderboard } from './leaderboard';

const dirs: string[] = [];
const STRONG_LOCAL_BOT = RANKED_BOTS.find((bot) => bot.id === 'ranked-bot-jev')!;
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fileRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'mongjin-ranked-')); dirs.push(dir);
  const path = join(dir, 'profiles.json');
  return { path, repo: new FileProfileRepository(path) };
}
function finishedGame(): BotLearningGame {
  let state = initialState(DEFAULT_CONFIG);
  for (let ply = 0; ply < 30 && !getResult(state, DEFAULT_CONFIG); ply++) {
    const moves = legalMoves(state, DEFAULT_CONFIG);
    const move = state.turn === 'BLACK'
      ? moves.find((m) => m.kind === 'MOVE' && m.to.r === m.from.r - 1)
      : moves.find((m) => m.kind === 'MOVE' && m.to.r === m.from.r);
    if (!move) throw new Error('Missing fixture move');
    state = applyMove(state, move);
  }
  const result = getResult(state, DEFAULT_CONFIG)!;
  return { moves: state.history, config: DEFAULT_CONFIG, side: 'BLACK', ...result };
}

it('상시 로컬 봇을 1200점으로 추가하고 기존 Elo·전적·학습을 재시작 후에도 보존한다', async () => {
  const { path, repo } = fileRepo();
  const now = '2026-09-07T00:00:00.000Z';
  await repo.importProfiles(RANKED_BOTS.filter((bot) => bot.id !== STRONG_LOCAL_BOT.id).map((bot) => ({
    playerId: bot.id, name: bot.name, token: `legacy-${bot.id}`,
    rating: bot.rating, wins: 0, losses: 0, createdAt: now, updatedAt: now,
  })));

  const seeded = await ensureRankedBots(repo);
  const original = seeded.find((profile) => profile.playerId === STRONG_LOCAL_BOT.id)!;
  expect(original).toMatchObject({
    playerId: 'ranked-bot-jev',
    name: '침착맨이할때까지',
    rating: 1200,
    wins: 0,
    losses: 0,
  });
  const preserved = {
    ...original,
    rating: 1537,
    wins: 12,
    losses: 4,
    botLearning: learnBotOpening(undefined, finishedGame()),
  };
  await repo.saveProfile(preserved);

  const profiles = await ensureRankedBots(repo);
  expect(profiles.map((p) => p.name)).toEqual(RANKED_BOTS.map((b) => b.name));
  expect(profiles).toHaveLength(RANKED_BOTS.length);
  expect(profiles.find((profile) => profile.playerId === preserved.playerId)).toEqual(preserved);
  const reopened = await ensureRankedBots(new FileProfileRepository(path));
  expect(reopened).toHaveLength(RANKED_BOTS.length);
  expect(reopened.find((profile) => profile.playerId === preserved.playerId)).toEqual(preserved);
  await repo.saveProfile({ ...preserved, playerId: 'human', token: 'human' });
  await expect(ensureRankedBots(repo)).rejects.toThrow('겹칩니다');
});

it('최근 상대를 반영해 선택하고 대국 중 학습은 고정한다', async () => {
  const { repo } = fileRepo(); const profiles = await ensureRankedBots(repo);
  const previous = profiles.find((profile) => profile.playerId === 'ranked-bot-furnace')!;
  const selected = selectRankedBot(profiles, 1200, { recentBotIds: [previous.playerId], random: () => 0 });
  expect(selected.playerId).not.toBe(previous.playerId);
  selected.botLearning = learnBotOpening(undefined, finishedGame());
  const bot = createRankedBot(selected, () => 0);
  expect(bot.name).toBe(selected.name); expect(bot.rating).toBe(selected.rating);
  selected.botLearning.games++;
  expect(bot.learning!.games).toBe(1);
  const state = initialState(DEFAULT_CONFIG);
  expect(legalMoves(state, DEFAULT_CONFIG)).toContainEqual(chooseOfficialBotMove(bot, state, DEFAULT_CONFIG));
});

function sampledSelections(
  profiles: StoredProfile[],
  rating: number,
  recentBotIds: readonly string[],
  draws = 7_000,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (let index = 0; index < draws; index += 1) {
    const selected = selectRankedBot(profiles, rating, {
      recentBotIds,
      random: () => (index + 0.5) / draws,
    });
    counts.set(selected.playerId, (counts.get(selected.playerId) ?? 0) + 1);
  }
  return counts;
}

it('상시 로컬 봇은 별도 입장 조건 없이 일반 다양성 추첨에 참여한다', async () => {
  const { repo } = fileRepo();
  const flat = (await ensureRankedBots(repo)).map((profile) => ({ ...profile, rating: 1200 }));
  const selections = sampledSelections(flat, 1200, []);
  expect(selections.size).toBe(RANKED_BOTS.length);
  expect(selections.get(STRONG_LOCAL_BOT.id)).toBeGreaterThan(0);
  expect(selections.get(STRONG_LOCAL_BOT.id)).toBeLessThan(7_000);
  const selectionCounts = [...selections.values()];
  expect(Math.max(...selectionCounts) - Math.min(...selectionCounts)).toBeLessThanOrEqual(1);

  const afterLocalBot = sampledSelections(flat, 1200, [STRONG_LOCAL_BOT.id]);
  expect(afterLocalBot.has(STRONG_LOCAL_BOT.id)).toBe(false);
});

it('상시 로컬 봇도 실제 Elo가 멀면 가까운 일반 후보보다 우선하지 않는다', async () => {
  const { repo } = fileRepo();
  const profiles = await ensureRankedBots(repo);
  const separated = profiles.map((profile) => ({
    ...profile,
    rating: profile.playerId === STRONG_LOCAL_BOT.id ? 1200 : 1800,
  }));
  expect(sampledSelections(separated, 1800, []).has(STRONG_LOCAL_BOT.id)).toBe(false);
});

it('가까운 후보를 유지하면서 최근 5경기의 반복 상대를 연속 가중치로 낮춘다', async () => {
  const { repo } = fileRepo();
  const flat = (await ensureRankedBots(repo)).map((profile) => ({ ...profile, rating: 1200 }));
  const candidateIds = flat.map((profile) => profile.playerId).sort().slice(0, 7);
  const recent = [candidateIds[0]!, candidateIds[1]!, candidateIds[1]!, candidateIds[2]!, candidateIds[3]!];
  const counts = sampledSelections(flat, 1200, recent);

  expect(counts.get(candidateIds[0]!) ?? 0).toBe(0);
  expect(counts.get(candidateIds[1]!) ?? 0).toBeLessThan(counts.get(candidateIds[4]!) ?? 0);
  expect(counts.get(candidateIds[2]!) ?? 0).toBeLessThan(counts.get(candidateIds[4]!) ?? 0);
});

it('가까운 후보가 충분하면 먼 Elo 봇을 뽑지 않고, 모든 후보가 최근 상대여도 매칭한다', async () => {
  const { repo } = fileRepo();
  const profiles = await ensureRankedBots(repo);
  const nearIds = new Set<string>(RANKED_BOTS.slice(0, 5).map((bot) => bot.id));
  const separated = profiles.map((profile, index) => ({
    ...profile,
    rating: index < 5 ? 1180 + index * 10 : 1800,
  }));
  const selected = sampledSelections(separated, 1200, []);
  expect([...selected.keys()].every((id) => nearIds.has(id))).toBe(true);

  const small = separated.slice(0, 3);
  const allRecent = small.map((profile) => profile.playerId);
  for (const random of [0, 0.25, 0.5, 0.999]) {
    const match = selectRankedBot(small, 1200, { recentBotIds: allRecent, random: () => random });
    expect(small.some((profile) => profile.playerId === match.playerId)).toBe(true);
    expect(match.playerId).not.toBe(allRecent[0]);
  }
  expect(selectRankedBot([small[0]!], 1200, { recentBotIds: [small[0]!.playerId] })).toEqual(small[0]);
});

it('운영 Elo에 모인 기존 7명과 새 초기 Elo를 함께 쓰면 안전 밴드 전체에서 상대 다양성이 늘어난다', async () => {
  const { repo } = fileRepo();
  const profiles = await ensureRankedBots(repo);
  const oldBots = RANKED_BOTS.slice(0, 7);
  const oldIds = new Set<string>(oldBots.map((bot) => bot.id));
  const liveOldRatings = [1296, 1294, 1259, 1290, 1302, 1285, 1283];
  const liveRatings = new Map<string, number>(
    oldBots.map((bot, index) => [bot.id, liveOldRatings[index]!] as const),
  );
  const roster = profiles.map((profile) => ({
    ...profile,
    rating: liveRatings.get(profile.playerId) ?? profile.rating,
  }));

  const oldSelections = sampledSelections(roster.filter((profile) => oldIds.has(profile.playerId)), 1200, []);
  const expandedSelections = sampledSelections(roster, 1200, []);
  const newSelections = [...expandedSelections.keys()].filter((id) => !oldIds.has(id));

  expect(oldSelections.size).toBe(7);
  expect(expandedSelections.size).toBeGreaterThan(oldSelections.size);
  expect(newSelections).toHaveLength(6);
});

it('정상 기보만 학습하고 3회부터 해당 진영/규칙/수순에만 제한된 보너스를 준다', () => {
  const game = finishedGame(); const root = initialState(DEFAULT_CONFIG);
  let memory = learnBotOpening(undefined, game);
  expect(memory.games).toBe(1);
  expect(learnedOpeningHints(memory, root, 'BLACK').moveBonus(root, game.moves[0]!)).toBe(0);
  memory = learnBotOpening(learnBotOpening(memory, game), game);
  const hints = learnedOpeningHints(memory, root, 'BLACK');
  const searchChild = { ...applyMove(root, game.moves[0]!), history: [], positionCounts: {} };
  expect(hints.evalBonus(searchChild)).toBeGreaterThan(0);
  expect(hints.moveBonus(root, game.moves[0]!)).toBeGreaterThan(0);
  expect(hints.evalBonus(applyMove(root, game.moves[0]!))).toBeGreaterThan(0);
  expect(hints.moveBonus(root, game.moves[0]!)).toBeLessThan(16);
  expect(learnedOpeningHints(memory, root, 'WHITE').evalBonus(applyMove(root, game.moves[0]!))).toBe(0);
  for (const reason of ['disconnect', 'resign']) expect(learnBotOpening(memory, { ...game, reason })).toEqual(memory);
  expect(learnBotOpening(memory, { ...game, winner: 'WHITE' })).toEqual(memory);
  expect(learnBotOpening(memory, { ...game, moves: game.moves.slice(0, 2) })).toEqual(memory);
  expect(learnedOpeningHints(memory, root, 'BLACK', { ...DEFAULT_CONFIG, kingCapture: !DEFAULT_CONFIG.kingCapture }).moveBonus(root, game.moves[0]!)).toBe(0);
  let losses = learnBotOpening(undefined, { ...game, side: 'WHITE' });
  losses = learnBotOpening(learnBotOpening(losses, { ...game, side: 'WHITE' }), { ...game, side: 'WHITE' });
  const whiteRoot = applyMove(root, game.moves[0]!);
  expect(learnedOpeningHints(losses, whiteRoot, 'WHITE').moveBonus(whiteRoot, game.moves[1]!)).toBeLessThan(0);
});

async function resultChecks(repo: ProfileRepository, suffix = '') {
  const profiles = await ensureRankedBots(repo);
  const bot = profiles.find((p) => p.playerId === RANKED_BOTS[0].id)!;
  const human: StoredProfile = { ...bot, playerId: `human-${suffix}`, token: `human-token-${suffix}`, name: `human-${suffix}`, rating: 1000, wins: 0, losses: 0, botLearning: undefined };
  await repo.saveProfile(human);
  const match = { matchId: `ranked-test-${suffix}`, roomId: 'ROOM', playerId: human.playerId, playerWon: false,
    botPlayerId: bot.playerId, botName: bot.name, botRating: bot.rating, botSearchRating: 1000,
    difficultyBand: 'balanced', reason: 'goal', completedAt: new Date().toISOString(), learningGame: finishedGame() };
  const results = await Promise.all([repo.recordBotMatch(match), repo.recordBotMatch(match)]);
  expect(results.filter((r) => r.recorded)).toHaveLength(1);
  const after = await repo.loadProfiles(); const learned = after.find((p) => p.playerId === bot.playerId)!;
  expect(learned.wins).toBe(bot.wins + 1);
  expect(learned.rating).toBe(bot.rating);
  expect(learned.botLearning!.games).toBe((bot.botLearning?.games ?? 0) + 1);
  expect(after.find((p) => p.playerId === human.playerId)!.losses).toBe(1);
  expect(await repo.getRecentBotOpponents(human.playerId, 1)).toEqual([bot.playerId]);
  expect(buildLeaderboard(after, 100, 0).find((p) => p.name === bot.name)!.rating).toBe(learned.rating);
  const staleHuman = { ...human, name: `renamed-${suffix}` };
  const saved = await repo.saveProfileMetadata(staleHuman);
  expect(saved.losses).toBe(1);
  expect(saved.rating).toBe(after.find((p) => p.playerId === human.playerId)!.rating);
  expect((await repo.loadProfiles()).find((p) => p.playerId === human.playerId)!.losses).toBe(1);
  return match;
}

it('양쪽 Elo·전적과 학습을 한 번 반영하고 재시작해도 중복 반영하지 않는다', async () => {
  const { path, repo } = fileRepo(); const match = await resultChecks(repo);
  const before = await repo.loadProfiles(); const reopened = new FileProfileRepository(path);
  expect(await reopened.loadProfiles()).toEqual(before);
  expect((await reopened.recordBotMatch(match)).recorded).toBe(false);
});

it.skipIf(!process.env.MONGJIN_TEST_DATABASE_URL)('Postgres 양쪽 결과·학습 동시 중복 처리 및 재연결', async () => {
  const repo = new PostgresProfileRepository(process.env.MONGJIN_TEST_DATABASE_URL!);
  try { await repo.initialize(); await resultChecks(repo, `${Date.now()}`); } finally { await repo.close(); }
  const reopened = new PostgresProfileRepository(process.env.MONGJIN_TEST_DATABASE_URL!);
  try { expect((await reopened.loadProfiles()).find((p) => p.playerId === RANKED_BOTS[0].id)!.botLearning!.games).toBeGreaterThan(0); }
  finally { await reopened.close(); }
}, 20000);


it('파일 commit 실패 후 같은 결과를 재시도해도 전적·학습이 정확히 한 번만 저장된다', async () => {
  const { path, repo } = fileRepo();
  const profiles = await ensureRankedBots(repo);
  const bot = profiles[0]!;
  const human = { ...bot, playerId: 'retry-human', token: 'retry-human', name: 'retry-human' };
  await repo.saveProfile(human);
  const before = await repo.loadProfiles();
  const match = { matchId: 'retry-match', roomId: 'retry-room', playerId: human.playerId,
    playerWon: false, botPlayerId: bot.playerId, botName: bot.name, botRating: bot.rating,
    botSearchRating: bot.rating, difficultyBand: 'balanced', reason: 'goal', completedAt: new Date().toISOString(),
    learningGame: finishedGame() };
  mkdirSync(`${path}.snapshot.json.tmp`);
  await expect(repo.recordBotMatch(match)).rejects.toThrow();
  expect(await repo.loadProfiles()).toEqual(before);
  expect(await new FileProfileRepository(path).loadProfiles()).toEqual(before);
  rmSync(`${path}.snapshot.json.tmp`, { recursive: true });
  expect((await repo.recordBotMatch(match)).recorded).toBe(true);
  expect((await repo.recordBotMatch(match)).recorded).toBe(false);
  expect((await repo.loadProfiles()).find((p) => p.playerId === bot.playerId)!.botLearning!.games).toBe(1);
});


it('구버전이 snapshot보다 나중에 바꾼 전적은 조용히 폐기하지 않고 복구를 요구한다', async () => {
  const { path, repo } = fileRepo(); const profiles = await ensureRankedBots(repo);
  writeFileSync(path, JSON.stringify(profiles.map((p) => ({ ...p, wins: p.wins + 1 }))));
  const later = new Date(Date.now() + 10000); utimesSync(path, later, later);
  expect(() => new FileProfileRepository(path)).toThrow('명시적으로 병합');
});

it('신규 유저에게는 실제 탐색 강도가 유저 Elo 이하인 봇만 배정하고, 첫 판에는 온보딩 도움을 준다', () => {
  const now = '2026-12-30T00:00:00.000Z';
  // 대국으로 화면 Elo가 부풀어 모두 1,260 이상이 된 상태를 흉내 낸다.
  const inflated: StoredProfile[] = RANKED_BOTS.map((bot, index) => ({
    playerId: bot.id, name: bot.name, token: `t-${bot.id}`, rating: 1260 + index * 10,
    wins: 0, losses: 0, createdAt: now, updatedAt: now,
  }));
  let seed = 1;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const picked = new Set<string>();
  for (let i = 0; i < 400; i++) {
    picked.add(selectRankedBot(inflated, 1200, { newcomer: true, random }).playerId);
  }
  for (const id of picked) {
    const definition = RANKED_BOTS.find((bot) => bot.id === id)!;
    expect(definition.searchRating ?? definition.rating).toBeLessThanOrEqual(1200);
  }
  expect(picked.has(STRONG_LOCAL_BOT.id)).toBe(false);
  expect(picked.size).toBeGreaterThan(1);

  // Elo가 아주 낮아도 상대는 반드시 나온다.
  const lowest = selectRankedBot(inflated, 600, { newcomer: true, random });
  expect(RANKED_BOTS.map((bot) => bot.id)).toContain(lowest.playerId);

  const profile = inflated[0]!;
  const first = createRankedBot(profile, () => 0.1, { completed: 0, recentWins: 0, recentLosses: 0 });
  const plain = createRankedBot(profile, () => 0.1);
  const later = createRankedBot(profile, () => 0.1, { completed: 5, recentWins: 1, recentLosses: 4 });
  expect(first.difficultyBand).toBe('onboarding');
  expect(first.search.maxNodes).toBeLessThan(plain.search.maxNodes);
  expect(later.difficultyBand).toBe('balanced');
  expect(later.search).toEqual(plain.search);
});
