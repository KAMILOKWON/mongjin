const ko = {
  title: '왕을 지키며,\n탈출로를 만드는 게임',
  description: '몽진은 왕과 호위로 겨루는\n2인 턴제 전략 보드게임이에요.',
  king: '왕', guard: '호위', start: '직접 두며 배워보기',
  sections: [
    { title: '내 왕을 목적지까지', body: '반대편 가운데 세 칸이 목적지예요.\n내 왕이 그중 한 칸에 닿으면 이겨요.' },
    { title: '호위로 길을 만들어요', body: '호위로 내 왕을 지키고 상대를 막아요.\n상대 왕을 잡아도 이길 수 있어요.' },
    { title: '한 차례에 한 가지 행동', body: '흑부터 번갈아 두어요.\n호위를 놓거나, 왕이나 호위를 움직여요.' },
  ],
};
const en: typeof ko = {
  title: 'Protect your king.\nFind a way through.',
  description: 'Mongjin is a turn-based strategy game\nfor two players, with kings and guards.',
  king: 'King', guard: 'Guard', start: 'Learn by playing',
  sections: [
    { title: 'Reach the goal with your king', body: 'The three central squares on the far edge are your goal.\nReach one with your king to win.' },
    { title: 'Make a path with your guards', body: 'Protect your king and block your opponent.\nCapturing the opposing king also wins.' },
    { title: 'One action each turn', body: 'Black plays first, then players take turns.\nPlace a guard, or move a king or guard.' },
  ],
};
const ja: typeof ko = {
  title: '王を守り、\n脱出への道をつくる',
  description: 'モンジンは王と護衛で戦う、\n2人用のターン制戦略ボードゲームです。',
  king: '王', guard: '護衛', start: '実際に動かして学ぶ',
  sections: [
    { title: '王を目的地へ', body: '反対側の中央3マスが目的地です。\n王がそのどれかに着けば勝ちです。' },
    { title: '護衛で道をつくる', body: '護衛で王を守り、相手を阻みます。\n相手の王を取っても勝てます。' },
    { title: '1ターンに1つの行動', body: '黒から交互に指します。\n護衛を置くか、王や護衛を動かします。' },
  ],
};
const zh: typeof ko = {
  title: '守护国王，\n开辟逃生之路',
  description: '梦尘是一款使用国王与护卫对弈的\n双人回合制策略棋类游戏。',
  king: '国王', guard: '护卫', start: '动手学习',
  sections: [
    { title: '让国王到达目标', body: '对面边线中央的三格是目标。\n己方国王到达其中一格即可获胜。' },
    { title: '用护卫开路', body: '用护卫保护国王、阻挡对手。\n吃掉对方国王也能获胜。' },
    { title: '每回合一个行动', body: '黑方先行，双方轮流行动。\n放置护卫，或移动国王或护卫。' },
  ],
};
const zhHant: typeof ko = {
  title: '守護國王，\n開闢脫困之路',
  description: 'MONGJIN 是一款由兩位玩家操作國王與護衛、輪流行棋的策略棋類遊戲。',
  king: '國王', guard: '護衛', start: '邊玩邊學',
  sections: [
    { title: '讓國王抵達目標格', body: '棋盤另一端中央的三個格子是目標。\n國王抵達其中一格就能獲勝。' },
    { title: '用護衛開路', body: '用護衛保護國王、阻擋對手。\n吃掉對方的國王也能獲勝。' },
    { title: '每回合只能採取一個行動', body: '黑方先行，雙方輪流行棋。\n放置護衛，或移動一枚國王或護衛。' },
  ],
};
export function tutorialIntro(lang: string) {
  return ({ ko, en, ja, zh, 'zh-Hant': zhHant } as Record<string, typeof ko>)[lang] ?? ko;
}
