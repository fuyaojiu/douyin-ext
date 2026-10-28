// 抖音关注列表接口里单个用户对象的最小形状（字段见设计文档 §2.1）
export function rawUser(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid: '1',
    sec_uid: 'S1',
    nickname: '用户',
    unique_id: 'user1',
    short_id: '0',
    avatar_thumb: { url_list: ['https://a/1.jpg'] },
    follower_count: 0,
    aweme_count: 0,
    total_favorited: 0,
    following_count: 0,
    secret: 0,
    live_status: 0,
    follow_status: 1,
    follower_status: 0,
    user_canceled: false,
    ban_user_functions: [],
    not_seen_item_id_list_v2: null,
    following_list_secondary_information_struct: {
      secondary_information_priority: 7,
      secondary_information_text: '签名',
      secondary_information_text_type: 0,
    },
    ...overrides,
  };
}
