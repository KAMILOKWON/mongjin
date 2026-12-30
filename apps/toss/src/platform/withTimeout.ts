/**
 * 첫 화면을 막는 대기 작업에 상한을 둔다.
 * 시간이 지나면 기다리지 않고 넘어가지만, 원래 작업은 계속 돌아 늦게라도 값을 채운다.
 */
export function withTimeout(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    task.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}
