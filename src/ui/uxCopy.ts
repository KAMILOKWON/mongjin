const en = {
  play: 'Play', points: 'pts', top: 'View #1', nearby: 'Around me', me: 'Me', ranking: 'Rankings', myRank: 'My ranking', unranked: 'Connect to see your ranking',
  rankingNote: 'Ranked by points. Equal ratings share a rank.', loading: 'Loading rankings…',
  empty: 'No players yet. Play a quick match to get started.', error: 'Could not load rankings. Check your connection and try again.',
  retry: 'Try again', more: 'Load more', refresh: 'Refresh', players: 'players', back: 'Back',
  learn: 'New here? Learn the rules', friend: 'Play with friends',
  actionHint: 'Select a piece to move, or place a guard on a marked cell.',
  king: 'King', guard: 'Guard', emptyCell: 'Empty', target: 'Move available', place: 'Place guard', capture: 'Capture available',
  profileError: 'Could not connect your profile. Please try again.',
};
export type UxCopy = typeof en;
export type UxLang = 'ko' | 'en' | 'ja' | 'zh' | 'zh-Hant';
const ko: UxCopy = {
  play: '대국', points: '점', top: '1위 보기', nearby: '내 순위로', me: '나', ranking: '랭킹', myRank: '내 순위', unranked: '연결 후 내 순위를 확인할 수 있어요',
  rankingNote: '점수 기준, 같은 점수는 공동 순위', loading: '랭킹을 불러오는 중',
  empty: '아직 등록된 선수가 없어요. 빠른 대전으로 시작해 보세요.', error: '랭킹을 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.',
  retry: '다시 시도', more: '더 보기', refresh: '새로고침', players: '명', back: '뒤로',
  learn: '처음이라면? 규칙 배우기', friend: '친구와 대국',
  actionHint: '말을 선택해 이동하거나, 표시된 칸에 호위를 놓으세요.',
  king: '왕', guard: '호위', emptyCell: '빈 칸', target: '이동 가능', place: '호위 배치 가능', capture: '잡기 가능',
  profileError: '프로필을 연결하지 못했어요. 다시 시도해 주세요.',
};
const ja: UxCopy = {
  play: '対局', points: '点', top: '1位を見る', nearby: '自分の順位へ', me: '自分', ranking: 'ランキング', myRank: '自分の順位', unranked: '接続すると順位を確認できます',
  rankingNote: '点数順、同じ点数は同順位', loading: 'ランキングを読み込み中',
  empty: 'まだプレイヤーがいません。対局を始めましょう。', error: '読み込めませんでした。接続を確認して再試行してください。',
  retry: '再試行', more: 'もっと見る', refresh: '更新', players: '人', back: '戻る',
  learn: '初めての方へ：ルールを学ぶ', friend: '友達と対局',
  actionHint: '駒を選んで移動するか、印のあるマスに護衛を置いてください。',
  king: '王', guard: '護衛', emptyCell: '空きマス', target: '移動可能', place: '護衛を配置可能', capture: '捕獲可能',
  profileError: 'プロフィールを接続できませんでした。再試行してください。',
};
const zh: UxCopy = {
  play: '对局', points: '分', top: '查看第1名', nearby: '我的附近', me: '我', ranking: '排行榜', myRank: '我的排名', unranked: '连接后可查看排名',
  rankingNote: '按分数排名，同分并列', loading: '正在加载排行榜',
  empty: '暂无玩家，开始快速对局吧。', error: '无法加载排行榜，请检查连接后重试。',
  retry: '重试', more: '加载更多', refresh: '刷新', players: '人', back: '返回',
  learn: '初次游玩？学习规则', friend: '与好友对局',
  actionHint: '选择棋子移动，或在标记的格子放置护卫。',
  king: '王', guard: '护卫', emptyCell: '空格', target: '可以移动', place: '可以放置护卫', capture: '可以捕获',
  profileError: '无法连接个人资料，请重试。',
};

const zhHant: UxCopy = {
  play: '對局', points: '分', top: '查看第 1 名', nearby: '回到我的排名', me: '我', ranking: '排行榜', myRank: '我的排名', unranked: '連線後即可查看排名',
  rankingNote: '依積分排名，同分並列', loading: '正在載入排行榜…',
  empty: '目前還沒有玩家，開始一場快速對戰吧。', error: '無法載入排行榜，請確認網路連線後再試。',
  retry: '再試一次', more: '載入更多', refresh: '重新整理', players: '位', back: '返回',
  learn: '第一次玩嗎？了解規則', friend: '與好友對戰',
  actionHint: '選擇棋子後移動，或在標示的格子放置護衛。',
  king: '王', guard: '護衛', emptyCell: '空格', target: '可移動', place: '可放置護衛', capture: '可吃子',
  profileError: '無法連結個人資料，請再試一次。',
};

export function uxCopy(lang: UxLang): UxCopy { return { ko, en, ja, zh, 'zh-Hant': zhHant }[lang]; }

export function scoreLabel(score: number, lang: UxLang = 'ko'): string {
  return `${score.toLocaleString(lang)}${lang === 'en' ? ' ' : ''}${uxCopy(lang).points}`;
}
