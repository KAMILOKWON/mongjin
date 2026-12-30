import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';

const serverDir = dirname(fileURLToPath(import.meta.url));
const delay = () => new Promise((resolve) => setTimeout(resolve, 20));
async function until<T>(read: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) { const result = await read(); if (result !== undefined) return result; await delay(); }
  throw new Error('서버 응답 시간 초과');
}
async function startServer(path: string) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'index.ts'], {
    cwd: serverDir, env: { ...process.env, DATABASE_URL: '', HOST: '127.0.0.1', PORT: '0', MONGJIN_PROFILE_DATA_FILE: path },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout!.on('data', (chunk) => { output += chunk; });
  child.stderr!.on('data', (chunk) => { output += chunk; });
  const url = await until(() => output.match(/ws:\/\/127\.0\.0\.1:\d+/)?.[0]);
  return { child, url };
}
async function stopServer(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM'); await exited;
}

it('이전 저장소의 옛 신분은 토큰이 정확히 맞을 때만 빈 새 프로필 대신 옛 프로필로 돌려보낸다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mongjin-previous-identity-'));
  const server = await startServer(join(dir, 'profiles.json'));
  const sockets: WebSocket[] = [];
  const hello = async (payload: object) => {
    const ws = new WebSocket(server.url); sockets.push(ws);
    const messages: any[] = [];
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    await until(() => ws.readyState === WebSocket.OPEN ? true : undefined);
    ws.send(JSON.stringify({ type: 'HELLO', ...payload }));
    const identity = await until(() => messages.find((message) => message.type === 'IDENTITY'));
    // IDENTITY 메시지에는 type·profile도 있으므로 신분 값만 돌려준다.
    return { playerId: identity.playerId as string, token: identity.token as string };
  };
  try {
    const old = await hello({});
    const fresh = await hello({});
    expect(fresh.playerId).not.toBe(old.playerId);

    // 토큰이 틀리면 남의 프로필을 가져갈 수 없다.
    const wrong = await hello({ ...fresh, previousIdentity: { playerId: old.playerId, token: `${old.token}x` } });
    expect(wrong.playerId).toBe(fresh.playerId);

    // 다른 토스 유저의 hash에 묶인 옛 프로필은 되찾지 않는다.
    const boundOld = await hello({});
    await hello({ ...boundOld, gameUserHash: 'hash-other-user-0001' });
    const otherFresh = await hello({});
    const blocked = await hello({ ...otherFresh, previousIdentity: boundOld, gameUserHash: 'hash-this-user-0002' });
    expect(blocked.playerId).toBe(otherFresh.playerId);

    // 토큰이 맞으면 빈 새 프로필 대신 옛 프로필로 돌아가고, 토스 hash도 옛 프로필에 묶인다.
    const recovered = await hello({ ...fresh, previousIdentity: old, gameUserHash: 'hash-this-user-0003' });
    expect(recovered).toMatchObject({ playerId: old.playerId, token: old.token });
    const byHash = await hello({ gameUserHash: 'hash-this-user-0003' });
    expect(byHash.playerId).toBe(old.playerId);

    // 기기에 신분이 전혀 없어도 옛 신분만으로 돌아온다.
    const another = await hello({});
    const onlyPrevious = await hello({ previousIdentity: another });
    expect(onlyPrevious.playerId).toBe(another.playerId);
  } finally {
    for (const ws of sockets) ws.close();
    await stopServer(server.child);
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
