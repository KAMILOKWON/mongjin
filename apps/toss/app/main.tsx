import { createRoot } from 'react-dom/client';
import { migrateSdk3Storage } from '@shared/platform/migrateSdk3Storage';
import { loadGameUserHash } from '@shared/platform/gameUserKey';
import { initSettings } from './settings';

async function bootstrap() {
  initSettings();
  await migrateSdk3Storage();
  // 첫 HELLO에 토스 유저 식별값을 실어 보내야 저장소가 지워진 기기도 기존 프로필로 돌아온다.
  await loadGameUserHash();
  // GameController가 저장소를 hydrate하기 전에 Origin 이전을 끝낸다.
  const { App } = await import('./App');
  createRoot(document.getElementById('app')!).render(<App />);
}

void bootstrap();
