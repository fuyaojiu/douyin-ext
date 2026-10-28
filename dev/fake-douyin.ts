// 开发预览用的假抖音接口：按 URL 路径返回和真实接口同形状的 JSON 文本
import type { Bridge } from '../src/content/bridge';
import type { XhrRequest, XhrResponse } from '../src/shared/messages';

const DAY = 86400;

// 固定种子的伪随机数，保证每次刷新生成同一批账号
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const idAt = (t: number, salt: number) => ((BigInt(t) << 32n) | BigInt(salt)).toString();

function makeUsers(count: number, nowSec: number) {
  const rand = rng(42);
  const users: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const banned = i % 85 === 0 && i / 85 < 113;
    const canceled = i === 42 || i === 4242;
    const isPrivate = i % 73 === 1 && (i - 1) / 73 < 131;
    const fans = Math.floor(10 ** (2 + rand() * 4.7));
    const aweme = banned || canceled ? 0 : rand() < 0.05 ? 0 : Math.floor(1 + rand() * 500);
    const mutual = !banned && !canceled && i % 40 === 3;
    const unseen = !banned && !canceled && aweme > 0 && i % 2 === 0
      ? Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, k) => idAt(nowSec - Math.floor(rand() * 20 * DAY), k))
      : null;
    users.push({
      uid: String(100000 + i),
      sec_uid: `MS4-fake-${i}`,
      nickname: banned ? String(10000000000 + i) : canceled ? `用户${2000000000 + i}` : `测试用户${i}`,
      unique_id: `fake${i}`,
      avatar_thumb: { url_list: [banned || canceled ? 'https://p3-pc.douyinpic.com/aweme/100x100/aweme-avatar/aweme_default_avatar.png' : `https://picsum.photos/seed/${i}/64`] },
      follower_count: fans,
      aweme_count: aweme,
      total_favorited: banned ? 0 : Math.floor(fans * (1 + rand() * 20)),
      following_count: Math.floor(rand() * 1000),
      secret: isPrivate ? 1 : 0,
      live_status: rand() < 0.03 ? 1 : 0,
      follow_status: mutual ? 2 : 1,
      follower_status: mutual ? 1 : 0,
      user_canceled: canceled,
      ban_user_functions: banned ? [30147, 18, 30135] : rand() < 0.1 ? [9] : [],
      not_seen_item_id_list_v2: unseen,
      following_list_secondary_information_struct: {
        secondary_information_priority: canceled ? 9 : unseen ? 6 : 7,
        secondary_information_text: canceled ? '该用户已注销' : unseen ? `${unseen.length}个作品未看` : '签名',
        secondary_information_text_type: canceled ? 9 : 0,
      },
    });
  }
  return users;
}

export function createFakeBridge(opts: { users: number; latencyMs: number }): Bridge {
  const nowSec = Math.floor(Date.now() / 1000);
  const users = makeUsers(opts.users, nowSec);
  const json = (body: unknown): XhrResponse => ({ status: 200, text: JSON.stringify(body) });

  function respond(req: XhrRequest): XhrResponse {
    const url = new URL(req.url, 'https://www.douyin.com');
    switch (url.pathname) {
      case '/aweme/v1/web/user/profile/self/':
        return json({ status_code: 0, user: { uid: '93', sec_uid: 'MS4-self' } });
      case '/aweme/v1/web/user/following/list/': {
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const page = users.slice(offset, offset + 20);
        return json({ status_code: 0, followings: page, has_more: offset + 20 < users.length, offset: offset + page.length, total: users.length });
      }
      case '/aweme/v1/web/aweme/post/': {
        const i = Number((url.searchParams.get('sec_user_id') ?? '').split('-').pop());
        // 相邻种子的第一个随机数几乎相同，先打散种子再丢弃第一个值
        const rand = rng(Math.imul(i + 1, 2654435761) >>> 0);
        rand();
        const latest = nowSec - Math.floor(rand() * 400 * DAY);
        return json({ status_code: 0, aweme_list: [{ create_time: latest - 30 * DAY, is_top: 1 }, { create_time: latest, is_top: 0 }] });
      }
      case '/aweme/v1/web/commit/follow/user/':
        return json({ status_code: 0, follow_status: 0 });
      default:
        return { status: 404, text: '' };
    }
  }

  return {
    xhr: (req) => new Promise((resolve) => setTimeout(() => resolve(respond(req)), opts.latencyMs)),
  };
}
