import { createRoot } from 'react-dom/client';
import { migrateSdk3Storage } from '@shared/platform/migrateSdk3Storage';
import { loadGameUserHash } from '@shared/platform/gameUserKey';
import { loadPreviousIdentity } from '@shared/platform/previousIdentity';
import { withTimeout } from '@shared/platform/withTimeout';
import { initSettings } from './settings';

const IDENTITY_WAIT_MS = 1_500;

async function bootstrap() {
  initSettings();
  await migrateSdk3Storage();
  // 첫 HELLO에 토스 유저 식별값과 이전 저장소의 옛 신분을 실어 보내야 기존 프로필로 돌아온다.
  // 첫 화면이 늦어지지 않도록 최대 1.5초만 기다리고, 늦게 온 값은 다음 연결부터 쓴다.
  await Promise.all([
    withTimeout(loadGameUserHash(), IDENTITY_WAIT_MS),
    withTimeout(loadPreviousIdentity(), IDENTITY_WAIT_MS),
  ]);
  // GameController가 저장소를 hydrate하기 전에 Origin 이전을 끝낸다.
  const { App } = await import('./App');
  createRoot(document.getElementById('app')!).render(<App />);
}

void bootstrap();
