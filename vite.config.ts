/// <reference types="vitest/config" />
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // GitHub Pages 하위 경로에서도 동작하도록 상대 경로 사용
  optimizeDeps: {
    // 저장소 안의 archive/ 및 네이티브 빌드 산출물을 앱 엔트리로 오인하지 않게 한다.
    entries: ['index.html'],
  },
  server: {
    watch: {
      ignored: [
        '**/android/**',
        '**/apps/mobile/android/**',
        '**/archive/**',
        '**/seabiscuit/**',
        '**/dist/**',
        '**/tmp/**',
      ],
    },
  },
  resolve: {
    // 앱인토스 SDK(~수백 MB) 없이 로컬/웹 빌드. 토스 배포 시 이 alias 블록을 제거하고 SDK 설치.
    alias: {
      '@apps-in-toss/web-framework': path.resolve(__dirname, 'src/stubs/apps-in-toss.ts'),
    },
  },
  test: {
    // 외장 볼륨에서 macOS가 만드는 AppleDouble 파일(._*) 제외.
    // archive/는 옛 버전 스냅샷이라 현행 코드 테스트 대상이 아니다
    // (watch.ignored·optimizeDeps.entries와 같은 취급). 중복된 무거운
    // AI 테스트가 병렬로 돌면 CPU 경합으로 벽시계 예산 테스트가 깨진다.
    exclude: ['**/node_modules/**', '**/dist/**', '**/sites/**', '**/._*', '**/archive/**'],
    // 많은 테스트가 chooseMove의 maxMs·롤아웃 deadlineMs 같은 벽시계
    // 예산을 전제하고, guard-pressure 정책은 결정당 30ms 상한이 있다.
    // 워커를 병렬로 띄우면 CPU 경합으로 그 예산이 실제 연산이 아닌
    // 스케줄링 대기에 소진돼 간헐 실패가 난다 (CI 배포 게이트에서 확인).
    // 느려도 결정론적인 직렬 실행을 택한다.
    maxWorkers: 1,
  },
});
