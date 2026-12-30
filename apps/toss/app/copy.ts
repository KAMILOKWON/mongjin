import { useSettings, type AppLocale } from './settings';

/** 내 정보·우편함·문의 화면 문구. 그 밖의 화면은 한국어 문구를 그대로 쓴다. */
export interface AppCopy {
  inbox: string;
  profile: string;
  back: string;
  close: string;
  retry: string;
  myProfile: string;
  myRecord: string;
  recordLine: string;
  rankLine: string;
  recordEmpty: string;
  nickname: string;
  nicknamePlaceholder: string;
  saveNickname: string;
  language: string;
  appearance: string;
  appearanceSystem: string;
  appearanceLight: string;
  appearanceDark: string;
  community: string;
  inquiry: string;
  achievements: string;
  achievementLine: string;
  achievementsError: string;
  inboxTitle: string;
  inboxEmpty: string;
  inboxLoading: string;
  inboxNoIdentity: string;
  inboxNetwork: string;
  inboxServer: string;
  inboxInvalid: string;
  inboxUnread: string;
  inboxOpenTournament: string;
  inboxBackToList: string;
  inboxMarkFailed: string;
  kindNotice: string;
  kindTournament: string;
  kindAchievement: string;
  feedbackTitle: string;
  messageLabel: string;
  messagePlaceholder: string;
  emailLabel: string;
  emailPlaceholder: string;
  emailHelper: string;
  disclosure: string;
  previewAction: string;
  previewHide: string;
  fieldAppVersion: string;
  fieldPlatform: string;
  fieldOsVersion: string;
  fieldLanguage: string;
  fieldPlayerId: string;
  fieldScreen: string;
  noPlayerId: string;
  submit: string;
  sending: string;
  successTitle: string;
  receipt: string;
  messageShort: string;
  messageLong: string;
  emailInvalid: string;
  requestInvalid: string;
  tooManyRequests: string;
  serviceUnavailable: string;
  invalidResponse: string;
  timeout: string;
  networkError: string;
}

const ko: AppCopy = {
  inbox: '우편함',
  profile: '내 정보',
  back: '뒤로',
  close: '닫기',
  retry: '다시 시도',
  myProfile: '내 프로필',
  myRecord: '내 전적',
  recordLine: '{wins}승 {losses}패\n승률 {rate}%',
  rankLine: '온라인 순위 {rank}위',
  recordEmpty: '대국을 두면 전적이 쌓입니다',
  nickname: '닉네임',
  nicknamePlaceholder: '2~12자',
  saveNickname: '닉네임 저장',
  language: '언어',
  appearance: '화면 모드',
  appearanceSystem: '기기 설정',
  appearanceLight: '라이트',
  appearanceDark: '다크',
  community: '디스코드 커뮤니티',
  inquiry: '문의 / 제보',
  achievements: '업적',
  achievementLine: '{date}',
  achievementsError: '업적을 불러오지 못했어요',
  inboxTitle: '우편함',
  inboxEmpty: '받은 메시지가 없어요',
  inboxLoading: '불러오는 중…',
  inboxNoIdentity: '프로필 연결 후 확인할 수 있어요',
  inboxNetwork: '연결을 확인하고 다시 시도해 주세요',
  inboxServer: '우편함을 불러오지 못했어요',
  inboxInvalid: '우편함 응답을 확인하지 못했어요',
  inboxUnread: '안 읽음 {count}개',
  inboxOpenTournament: '대회 보기',
  inboxBackToList: '목록',
  inboxMarkFailed: '읽음 표시를 저장하지 못했어요',
  kindNotice: '공지',
  kindTournament: '대회',
  kindAchievement: '업적',
  feedbackTitle: '문의 / 제보',
  messageLabel: '내용',
  messagePlaceholder: '문의나 제보 내용을 적어 주세요',
  emailLabel: '답변받을 이메일',
  emailPlaceholder: 'name@example.com',
  emailHelper: '답변을 원하시면 이메일을 입력해 주세요.',
  disclosure: '앱 버전, 운영체제, 언어와 플레이어 ID 등 진단 정보를 함께 보냅니다.',
  previewAction: '전송 정보 보기',
  previewHide: '전송 정보 접기',
  fieldAppVersion: '앱 버전',
  fieldPlatform: '플랫폼',
  fieldOsVersion: '실행 환경',
  fieldLanguage: '언어',
  fieldPlayerId: '플레이어 ID',
  fieldScreen: '화면',
  noPlayerId: '없음',
  submit: '보내기',
  sending: '보내는 중…',
  successTitle: '문의가 접수됐어요',
  receipt: '접수 번호: {receiptId}',
  messageShort: '내용을 입력해 주세요.',
  messageLong: '내용은 3000자까지 입력할 수 있어요.',
  emailInvalid: '이메일 주소를 확인해 주세요.',
  requestInvalid: '입력 내용을 확인해 주세요.',
  tooManyRequests: '요청이 많아요. 잠시 후 다시 시도해 주세요.',
  serviceUnavailable: '문의 접수 서비스를 사용할 수 없습니다. 나중에 다시 시도해 주세요.',
  invalidResponse: '접수 여부를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.',
  timeout: '전송 시간이 초과됐어요. 연결을 확인하고 다시 시도해 주세요.',
  networkError: '전송하지 못했어요. 연결을 확인하고 다시 시도해 주세요.',
};

const en: AppCopy = {
  inbox: 'Inbox',
  profile: 'Profile',
  back: 'Back',
  close: 'Close',
  retry: 'Try again',
  myProfile: 'My Profile',
  myRecord: 'Record',
  recordLine: '{wins}W {losses}L\nWin rate {rate}%',
  rankLine: 'Online rank #{rank}',
  recordEmpty: 'Your record appears after you play',
  nickname: 'Nickname',
  nicknamePlaceholder: '2–12 characters',
  saveNickname: 'Save Nickname',
  language: 'Language',
  appearance: 'Appearance',
  appearanceSystem: 'System',
  appearanceLight: 'Light',
  appearanceDark: 'Dark',
  community: 'Discord Community',
  inquiry: 'Contact / Report',
  achievements: 'Achievements',
  achievementLine: '{date}',
  achievementsError: 'Could not load achievements',
  inboxTitle: 'Inbox',
  inboxEmpty: 'No messages',
  inboxLoading: 'Loading…',
  inboxNoIdentity: 'Available after your profile connects',
  inboxNetwork: 'Check your connection and try again',
  inboxServer: 'Could not load the inbox',
  inboxInvalid: 'Could not read the inbox response',
  inboxUnread: '{count} unread',
  inboxOpenTournament: 'View tournament',
  inboxBackToList: 'List',
  inboxMarkFailed: 'Could not save the read state',
  kindNotice: 'Notice',
  kindTournament: 'Tournament',
  kindAchievement: 'Achievement',
  feedbackTitle: 'Contact / Report',
  messageLabel: 'Message',
  messagePlaceholder: 'Write your question or report',
  emailLabel: 'Reply email',
  emailPlaceholder: 'name@example.com',
  emailHelper: 'Enter an email if you would like a reply.',
  disclosure: 'App version, platform, language, and diagnostic details are sent with your message.',
  previewAction: 'Review sent details',
  previewHide: 'Hide sent details',
  fieldAppVersion: 'App version',
  fieldPlatform: 'Platform',
  fieldOsVersion: 'Environment',
  fieldLanguage: 'Language',
  fieldPlayerId: 'Player ID',
  fieldScreen: 'Screen',
  noPlayerId: 'None',
  submit: 'Send',
  sending: 'Sending…',
  successTitle: 'Message received',
  receipt: 'Receipt: {receiptId}',
  messageShort: 'Enter a message.',
  messageLong: 'The message can be up to 3000 characters.',
  emailInvalid: 'Check the email address.',
  requestInvalid: 'Check the information and try again.',
  tooManyRequests: 'Too many requests. Try again in a little while.',
  serviceUnavailable: 'The contact service is unavailable. Please try again later.',
  invalidResponse: 'We could not confirm receipt. Retry with the same message.',
  timeout: 'The request timed out. Check your connection and try again.',
  networkError: 'Could not send the message. Check your connection and try again.',
};

const ja: AppCopy = {
  inbox: '受信箱',
  profile: 'マイページ',
  back: '戻る',
  close: '閉じる',
  retry: '再試行',
  myProfile: 'マイプロフィール',
  myRecord: '戦績',
  recordLine: '{wins}勝 {losses}敗\n勝率 {rate}%',
  rankLine: 'オンライン順位 {rank}位',
  recordEmpty: '対局すると戦績が表示されます',
  nickname: 'ニックネーム',
  nicknamePlaceholder: '2〜12文字',
  saveNickname: 'ニックネームを保存',
  language: '言語',
  appearance: '表示モード',
  appearanceSystem: '端末の設定',
  appearanceLight: 'ライト',
  appearanceDark: 'ダーク',
  community: 'Discordコミュニティ',
  inquiry: 'お問い合わせ / 報告',
  achievements: '実績',
  achievementLine: '{date}',
  achievementsError: '実績を読み込めませんでした',
  inboxTitle: '受信箱',
  inboxEmpty: 'メッセージはありません',
  inboxLoading: '読み込み中…',
  inboxNoIdentity: 'プロフィール接続後に確認できます',
  inboxNetwork: '接続を確認して再度お試しください',
  inboxServer: '受信箱を読み込めませんでした',
  inboxInvalid: '受信箱の応答を確認できませんでした',
  inboxUnread: '未読 {count}件',
  inboxOpenTournament: '大会を見る',
  inboxBackToList: '一覧',
  inboxMarkFailed: '既読を保存できませんでした',
  kindNotice: 'お知らせ',
  kindTournament: '大会',
  kindAchievement: '実績',
  feedbackTitle: 'お問い合わせ / 報告',
  messageLabel: '内容',
  messagePlaceholder: 'お問い合わせや報告を入力してください',
  emailLabel: '返信用メールアドレス',
  emailPlaceholder: 'name@example.com',
  emailHelper: '返信を希望する場合はメールアドレスを入力してください。',
  disclosure: 'アプリのバージョン、プラットフォーム、言語などの診断情報を送信します。',
  previewAction: '送信情報を確認',
  previewHide: '送信情報を閉じる',
  fieldAppVersion: 'アプリのバージョン',
  fieldPlatform: 'プラットフォーム',
  fieldOsVersion: '実行環境',
  fieldLanguage: '言語',
  fieldPlayerId: 'プレイヤーID',
  fieldScreen: '画面',
  noPlayerId: 'なし',
  submit: '送信',
  sending: '送信中…',
  successTitle: 'お問い合わせを受け付けました',
  receipt: '受付番号: {receiptId}',
  messageShort: '内容を入力してください。',
  messageLong: '内容は3000文字まで入力できます。',
  emailInvalid: 'メールアドレスを確認してください。',
  requestInvalid: '入力内容を確認してください。',
  tooManyRequests: '送信が多すぎます。少し待ってから再度お試しください。',
  serviceUnavailable: '現在お問い合わせを受け付けられません。後ほど再度お試しください。',
  invalidResponse: '受付を確認できませんでした。同じ内容で再度お試しください。',
  timeout: '時間切れになりました。接続を確認して再度お試しください。',
  networkError: '送信できませんでした。接続を確認して再度お試しください。',
};

const zh: AppCopy = {
  inbox: '收件箱',
  profile: '个人资料',
  back: '返回',
  close: '关闭',
  retry: '重试',
  myProfile: '个人资料',
  myRecord: '战绩',
  recordLine: '{wins}胜 {losses}负\n胜率 {rate}%',
  rankLine: '在线排名第 {rank} 名',
  recordEmpty: '对局后显示战绩',
  nickname: '昵称',
  nicknamePlaceholder: '2~12个字',
  saveNickname: '保存昵称',
  language: '语言',
  appearance: '显示模式',
  appearanceSystem: '跟随系统',
  appearanceLight: '浅色',
  appearanceDark: '深色',
  community: 'Discord 社区',
  inquiry: '联系 / 反馈',
  achievements: '成就',
  achievementLine: '{date}',
  achievementsError: '无法加载成就',
  inboxTitle: '收件箱',
  inboxEmpty: '暂无消息',
  inboxLoading: '正在加载…',
  inboxNoIdentity: '连接个人资料后可查看',
  inboxNetwork: '请检查连接后重试',
  inboxServer: '无法加载收件箱',
  inboxInvalid: '无法读取收件箱响应',
  inboxUnread: '{count}条未读',
  inboxOpenTournament: '查看比赛',
  inboxBackToList: '列表',
  inboxMarkFailed: '无法保存已读状态',
  kindNotice: '公告',
  kindTournament: '比赛',
  kindAchievement: '成就',
  feedbackTitle: '联系 / 反馈',
  messageLabel: '内容',
  messagePlaceholder: '请输入问题或反馈',
  emailLabel: '回复邮箱',
  emailPlaceholder: 'name@example.com',
  emailHelper: '如需回复，请填写邮箱。',
  disclosure: '将一并发送应用版本、运行环境、语言和玩家ID等诊断信息。',
  previewAction: '查看发送信息',
  previewHide: '收起发送信息',
  fieldAppVersion: '应用版本',
  fieldPlatform: '平台',
  fieldOsVersion: '运行环境',
  fieldLanguage: '语言',
  fieldPlayerId: '玩家ID',
  fieldScreen: '页面',
  noPlayerId: '无',
  submit: '发送',
  sending: '正在发送…',
  successTitle: '已收到反馈',
  receipt: '受理编号：{receiptId}',
  messageShort: '请输入内容。',
  messageLong: '内容最多3000字。',
  emailInvalid: '请检查邮箱地址。',
  requestInvalid: '请检查填写的信息。',
  tooManyRequests: '请求过多，请稍后重试。',
  serviceUnavailable: '反馈服务暂不可用，请稍后重试。',
  invalidResponse: '无法确认是否收到，请用相同内容重试。',
  timeout: '发送超时，请检查连接后重试。',
  networkError: '发送失败，请检查连接后重试。',
};

const zhHant: AppCopy = {
  inbox: '收件匣',
  profile: '個人資料',
  back: '返回',
  close: '關閉',
  retry: '再試一次',
  myProfile: '個人資料',
  myRecord: '戰績',
  recordLine: '{wins} 勝 {losses} 敗\n勝率 {rate}%',
  rankLine: '線上排名第 {rank} 名',
  recordEmpty: '對局後顯示戰績',
  nickname: '暱稱',
  nicknamePlaceholder: '2～12 個字',
  saveNickname: '儲存暱稱',
  language: '語言',
  appearance: '顯示模式',
  appearanceSystem: '跟隨系統',
  appearanceLight: '淺色',
  appearanceDark: '深色',
  community: 'Discord 社群',
  inquiry: '聯絡 / 回報',
  achievements: '成就',
  achievementLine: '{date}',
  achievementsError: '無法載入成就',
  inboxTitle: '收件匣',
  inboxEmpty: '目前沒有訊息',
  inboxLoading: '正在載入…',
  inboxNoIdentity: '連結個人資料後即可查看',
  inboxNetwork: '請確認連線後再試',
  inboxServer: '無法載入收件匣',
  inboxInvalid: '無法讀取收件匣回應',
  inboxUnread: '{count} 則未讀',
  inboxOpenTournament: '查看比賽',
  inboxBackToList: '列表',
  inboxMarkFailed: '無法儲存已讀狀態',
  kindNotice: '公告',
  kindTournament: '比賽',
  kindAchievement: '成就',
  feedbackTitle: '聯絡 / 回報',
  messageLabel: '內容',
  messagePlaceholder: '請輸入問題或回報內容',
  emailLabel: '回覆電子郵件',
  emailPlaceholder: 'name@example.com',
  emailHelper: '若需要回覆，請填寫電子郵件。',
  disclosure: '會一併傳送應用程式版本、執行環境、語言與玩家 ID 等診斷資訊。',
  previewAction: '查看傳送資訊',
  previewHide: '收起傳送資訊',
  fieldAppVersion: '應用程式版本',
  fieldPlatform: '平台',
  fieldOsVersion: '執行環境',
  fieldLanguage: '語言',
  fieldPlayerId: '玩家 ID',
  fieldScreen: '頁面',
  noPlayerId: '無',
  submit: '傳送',
  sending: '正在傳送…',
  successTitle: '已收到回報',
  receipt: '受理編號：{receiptId}',
  messageShort: '請輸入內容。',
  messageLong: '內容最多 3000 字。',
  emailInvalid: '請確認電子郵件地址。',
  requestInvalid: '請確認填寫的資訊。',
  tooManyRequests: '請求過多，請稍後再試。',
  serviceUnavailable: '回報服務暫時無法使用，請稍後再試。',
  invalidResponse: '無法確認是否收到，請用相同內容再試。',
  timeout: '傳送逾時，請確認連線後再試。',
  networkError: '傳送失敗，請確認連線後再試。',
};

export const APP_COPY: Record<AppLocale, AppCopy> = { ko, en, ja, zh, 'zh-Hant': zhHant };

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`));
}

export function useCopy(): AppCopy {
  return APP_COPY[useSettings().locale];
}
