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
  return { child, url, output: () => output };
}
async function stopServer(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM'); await exited;
}
function connect(url: string) {
  const ws = new WebSocket(url);
  const messages: any[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
  return { ws,
    async send(payload: object) { await until(() => ws.readyState === WebSocket.OPEN ? true : undefined); ws.send(JSON.stringify(payload)); },
    next(type: string) { return until(() => {
      const index = messages.findIndex((message) => message.type === type);
      return index < 0 ? undefined : messages.splice(index, 1)[0];
    }); },
  };
}

it('게임 로그인 hash로 저장소가 지워진 기기도 같은 프로필을 받고, 기존 기기 프로필은 처음 받은 hash에 묶인다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mongjin-game-hash-wire-'));
  const path = join(dir, 'profiles.json');
  let server = await startServer(path);
  const sockets: WebSocket[] = [];
  const hello = async (payload: object) => {
    const client = connect(server.url); sockets.push(client.ws);
    await client.send({ type: 'HELLO', ...payload });
    return (await client.next('IDENTITY')) as { playerId: string; token: string };
  };
  try {
    // 구버전처럼 hash 없이 만든 기기 프로필
    const device = await hello({});
    // 같은 기기가 업데이트 후 hash와 함께 접속하면 기존 프로필에 hash가 묶인다
    const linked = await hello({ playerId: device.playerId, token: device.token, gameUserHash: 'hash-user-a-0001' });
    expect(linked).toMatchObject({ playerId: device.playerId, token: device.token });
    // 저장소가 지워져 토큰이 없어도 같은 hash면 같은 프로필
    expect(await hello({ gameUserHash: 'hash-user-a-0001' })).toMatchObject({ playerId: device.playerId, token: device.token });
    // 저장소가 지워진 뒤 새로 받은 다른 프로필 토큰이 남아 있어도 hash 프로필이 우선한다
    const stray = await hello({});
    expect(await hello({ playerId: stray.playerId, token: stray.token, gameUserHash: 'hash-user-a-0001' }))
      .toMatchObject({ playerId: device.playerId });
    // 다른 토스 유저는 별도 프로필
    const other = await hello({ gameUserHash: 'hash-user-b-0002' });
    expect(other.playerId).not.toBe(device.playerId);
    // 형식이 잘못된 hash는 무시하고 기존처럼 새 프로필
    const invalid = await hello({ gameUserHash: 'x' });
    expect([device.playerId, other.playerId]).not.toContain(invalid.playerId);
    // 재시작 후에도 hash 연결이 유지된다
    await stopServer(server.child);
    server = await startServer(path);
    expect(await hello({ gameUserHash: 'hash-user-a-0001' })).toMatchObject({ playerId: device.playerId });
    expect(await hello({ gameUserHash: 'hash-user-b-0002' })).toMatchObject({ playerId: other.playerId });
  } finally {
    for (const ws of sockets) ws.terminate();
    await stopServer(server.child);
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
