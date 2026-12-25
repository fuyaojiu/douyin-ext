// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { parseCollections, parseItem, parseUpvotes } from '../../src/zhihu/parse';
import { activity, anonymous, rawAnswer, rawArticle, rawPin, rawZvideo } from './fixtures';

describe('parseItem', () => {
  it('回答：标题取问题标题', () => {
    expect(parseItem(rawAnswer())).toEqual({
      key: 'answer:2119035925321750001',
      kind: 'answer',
      title: '怎样挑一口好锅？',
      author: { name: '林溪', url: 'https://www.zhihu.com/people/lin-xi' },
      url: 'https://www.zhihu.com/question/12994677000/answer/2119035925321750001',
      createdAt: 1735689600,
      voteup: 52,
      noReprint: false,
      html: '<p>先看锅底。</p>',
    });
  });

  it('动态接口给的是 api.zhihu.com 地址，换成网页地址', () => {
    expect(parseItem(rawAnswer({ url: 'https://api.zhihu.com/answers/2119035925321750001' }))!.url).toBe('https://www.zhihu.com/question/12994677000/answer/2119035925321750001');
    expect(parseItem(rawArticle({ url: 'https://api.zhihu.com/articles/900100200300400500' }))!.url).toBe('https://zhuanlan.zhihu.com/p/900100200300400500');
    expect(parseItem(rawPin({ url: '/pins/2070126308324010001' }))!.url).toBe('https://www.zhihu.com/pin/2070126308324010001');
  });

  it('id 是超出安全范围的数字时，从地址里取，避免末尾几位变掉', () => {
    const raw = JSON.parse('{"id": 2119035925321750001}') as { id: number };
    expect(parseItem(rawAnswer({ id: raw.id }))!.key).toBe('answer:2119035925321750001');
  });

  it('标出作者禁止转载', () => {
    expect(parseItem(rawAnswer({ is_copyable: false }))!.noReprint).toBe(true);
  });

  it('匿名用户没有主页链接', () => {
    expect(parseItem(rawAnswer({ author: anonymous }))!.author).toEqual({ name: '匿名用户', url: null });
  });

  it('文章', () => {
    expect(parseItem(rawArticle())).toMatchObject({ key: 'article:900100200300400500', kind: 'article', title: '炒锅选购指南', createdAt: 1735689600, voteup: 8 });
  });

  it('想法：文字和图片块合成正文，没有标题时用正文开头', () => {
    const pin = parseItem(rawPin())!;
    expect(pin.title).toBe('今天把锅开好了，放了点油。');
    expect(pin.voteup).toBe(3);
    expect(pin.html).toContain('今天把锅开好了');
    expect(pin.html).toContain('https://pica.zhimg.com/v2-aa.jpg?source=x');
  });

  it('想法：有标题时用标题；正文太长时标题只取前 30 个字；只有图片时用日期', () => {
    expect(parseItem(rawPin({ content: [{ type: 'text', title: '开锅记', content: '<p>内容</p>' }] }))!.title).toBe('开锅记');
    expect(parseItem(rawPin({ content: [{ type: 'text', title: '', content: `<p>${'锅'.repeat(50)}</p>` }] }))!.title).toBe('锅'.repeat(30));
    expect(parseItem(rawPin({ content: [{ type: 'image', url: 'https://pic1.zhimg.com/a.jpg' }] }))!.title).toBe('想法 2025-01-01');
  });

  it('视频：只有简介、封面和链接', () => {
    const v = parseItem(rawZvideo())!;
    expect(v).toMatchObject({ key: 'zvideo:1320000000000000001', title: '三分钟学会开锅', createdAt: 1735689600 });
    expect(v.html).toContain('一口锅的开始 &lt;3');
    expect(v.html).toContain('https://pic1.zhimg.com/v2-cover.jpg');
  });

  it('不认识的类型和残缺数据返回 null', () => {
    for (const raw of [null, {}, { type: 'ebook', id: '1' }, rawAnswer({ content: undefined }), rawAnswer({ is_deleted: true })]) expect(parseItem(raw)).toBeNull();
  });
});

describe('parseCollections', () => {
  it('取出 id、名称、条数', () => {
    expect(parseCollections({ data: [{ id: 724723509, title: '我的收藏', item_count: 104 }, { id: 5, title: '菜谱', answer_count: 3 }], paging: { is_end: true } })).toEqual({
      collections: [{ id: '724723509', title: '我的收藏', count: 104 }, { id: '5', title: '菜谱', count: 3 }],
      isEnd: true,
    });
  });
});

describe('parseUpvotes', () => {
  it('只留下赞同的回答、文章和想法', () => {
    const page = parseUpvotes({
      data: [
        activity('MEMBER_VOTEUP_ANSWER', 300, rawAnswer()),
        activity('MEMBER_ANSWER_QUESTION', 250, rawAnswer()),
        activity('MEMBER_VOTEUP_ARTICLE', 200, rawArticle(), { is_sticky: true }),
        activity('MEMBER_VOTE_PIN', 100, rawPin()),
        activity('MEMBER_FOLLOW_QUESTION', 50, {}),
      ],
      paging: { is_end: false },
    });
    expect(page.isEnd).toBe(false);
    expect(page.entries.map((e) => [e.time, e.sticky, e.item?.key])).toEqual([
      [300, false, 'answer:2119035925321750001'],
      [200, true, 'article:900100200300400500'],
      [100, false, 'pin:2070126308324010001'],
    ]);
  });

  it('赞同的内容已被删除时保留记录，但没有内容', () => {
    const page = parseUpvotes({ data: [activity('MEMBER_VOTEUP_ANSWER', 300, { type: 'answer', id: '9', is_deleted: true })], paging: { is_end: true } });
    expect(page).toEqual({ entries: [{ id: '300000', time: 300, sticky: false, item: null }], isEnd: true });
  });
});
