import type { InvitationCloseReason, InvitationErrorCode, PlayerPresence } from '../net/invitationProtocol';

type Copy = {
  profile: string; invite: string; incoming: string; outgoing: string;
  accept: string; decline: string; cancel: string; visibility: string;
  shown: string; hidden: string; saving: string; remainingTime: string; visibilityHint: string;
  onlineFilter: string; onlineEmpty: string; loadMore: string;
  presence: Record<PlayerPresence, string>;
  closed: Record<InvitationCloseReason, string>;
  error: Record<InvitationErrorCode, string>;
};

export const invitationCopy: Record<'ko' | 'en' | 'ja' | 'zh' | 'zh-Hant', Copy> = {
  ko: {
    onlineFilter: '접속 중', onlineEmpty: '접속 중인 사람이 없습니다', loadMore: '더 보기',
    profile: '프로필', invite: '대국 초대', incoming: '대국 초대', outgoing: '초대 보냄',
    accept: '수락', decline: '거절', cancel: '초대 취소', visibility: '접속 상태 표시',
    shown: '표시', hidden: '숨김', saving: '저장 중', remainingTime: '남은 시간', visibilityHint: '숨기면 접속 상태가 표시되지 않고 대국 초대를 받지 않습니다.',
    presence: { offline: '접속 안 함', idle: '접속 중', matching: '매칭 중', playing: '대국 중' },
    closed: { accepted: '초대를 수락했습니다', declined: '초대를 거절했습니다', cancelled: '초대가 취소되었습니다', expired: '초대 시간이 만료되었습니다', unavailable: '상대가 지금 대국할 수 없습니다' },
    error: { SELF_INVITE: '자신을 초대할 수 없습니다', UNAVAILABLE: '상대가 지금 초대를 받을 수 없습니다', BUSY: '대국을 마친 뒤 초대해 주세요', PENDING: '진행 중인 초대를 먼저 마쳐 주세요', NOT_FOUND: '초대가 종료되었습니다', INVALID_REQUEST: '초대를 다시 확인해 주세요', SAVE_FAILED: '설정을 저장하지 못했습니다. 다시 시도해 주세요.' },
  },
  en: {
    onlineFilter: 'Online', onlineEmpty: 'No players online', loadMore: 'Show more',
    profile: 'Profile', invite: 'Invite to match', incoming: 'Match invitation', outgoing: 'Invitation sent',
    accept: 'Accept', decline: 'Decline', cancel: 'Cancel invitation', visibility: 'Show online status',
    shown: 'Shown', hidden: 'Hidden', saving: 'Saving', remainingTime: 'Time remaining', visibilityHint: 'Hiding your status also stops match invitations.',
    presence: { offline: 'Offline', idle: 'Online', matching: 'Finding a match', playing: 'In a match' },
    closed: { accepted: 'Invitation accepted', declined: 'Invitation declined', cancelled: 'Invitation cancelled', expired: 'Invitation expired', unavailable: 'The player is no longer available' },
    error: { SELF_INVITE: 'You cannot invite yourself', UNAVAILABLE: 'This player cannot receive invitations right now', BUSY: 'Finish your match before inviting', PENDING: 'Finish your current invitation first', NOT_FOUND: 'This invitation has ended', INVALID_REQUEST: 'Please check the invitation', SAVE_FAILED: 'Could not save the setting. Please try again.' },
  },
  ja: {
    onlineFilter: 'オンライン', onlineEmpty: 'オンラインのプレイヤーはいません', loadMore: 'さらに表示',
    profile: 'プロフィール', invite: '対局に招待', incoming: '対局への招待', outgoing: '招待を送信',
    accept: '承諾', decline: '辞退', cancel: '招待を取り消す', visibility: '接続状態の表示',
    shown: '表示', hidden: '非表示', saving: '保存中', remainingTime: '残り時間', visibilityHint: '非表示にすると接続状態が表示されず、対局の招待も届きません。',
    presence: { offline: 'オフライン', idle: 'オンライン', matching: '対戦相手を検索中', playing: '対局中' },
    closed: { accepted: '招待を承諾しました', declined: '招待を辞退しました', cancelled: '招待が取り消されました', expired: '招待の期限が切れました', unavailable: '相手は現在対局できません' },
    error: { SELF_INVITE: '自分は招待できません', UNAVAILABLE: '相手は現在招待を受け取れません', BUSY: '対局を終えてから招待してください', PENDING: '現在の招待を先に終了してください', NOT_FOUND: 'この招待は終了しました', INVALID_REQUEST: '招待を再確認してください', SAVE_FAILED: '設定を保存できませんでした。再試行してください。' },
  },
  zh: {
    onlineFilter: '在线', onlineEmpty: '没有在线玩家', loadMore: '显示更多',
    profile: '个人资料', invite: '邀请对局', incoming: '对局邀请', outgoing: '邀请已发送',
    accept: '接受', decline: '拒绝', cancel: '取消邀请', visibility: '显示在线状态',
    shown: '显示', hidden: '隐藏', saving: '保存中', remainingTime: '剩余时间', visibilityHint: '隐藏后不显示在线状态，也不会收到对局邀请。',
    presence: { offline: '离线', idle: '在线', matching: '匹配中', playing: '对局中' },
    closed: { accepted: '已接受邀请', declined: '已拒绝邀请', cancelled: '邀请已取消', expired: '邀请已过期', unavailable: '对方暂时无法对局' },
    error: { SELF_INVITE: '不能邀请自己', UNAVAILABLE: '对方暂时无法接收邀请', BUSY: '请结束对局后再邀请', PENDING: '请先结束当前邀请', NOT_FOUND: '邀请已结束', INVALID_REQUEST: '请重新确认邀请', SAVE_FAILED: '无法保存设置，请重试。' },
  },
  'zh-Hant': {
    onlineFilter: '上線', onlineEmpty: '沒有上線玩家', loadMore: '顯示更多',
    profile: '個人資料', invite: '邀請對局', incoming: '對局邀請', outgoing: '邀請已傳送',
    accept: '接受', decline: '拒絕', cancel: '取消邀請', visibility: '顯示上線狀態',
    shown: '顯示', hidden: '隱藏', saving: '儲存中', remainingTime: '剩餘時間', visibilityHint: '隱藏後不顯示上線狀態，也不會收到對局邀請。',
    presence: { offline: '離線', idle: '上線', matching: '配對中', playing: '對局中' },
    closed: { accepted: '已接受邀請', declined: '已拒絕邀請', cancelled: '邀請已取消', expired: '邀請已過期', unavailable: '對方暫時無法對局' },
    error: { SELF_INVITE: '不能邀請自己', UNAVAILABLE: '對方暫時無法接收邀請', BUSY: '請結束對局後再邀請', PENDING: '請先結束目前邀請', NOT_FOUND: '邀請已結束', INVALID_REQUEST: '請重新確認邀請', SAVE_FAILED: '無法儲存設定，請重試。' },
  },
};
