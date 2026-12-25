// 按 2026-12-24 实测的接口结构手写的样本，内容是虚构的
export const author = { id: 'a1b2', url_token: 'lin-xi', name: '林溪', type: 'people', url: 'https://www.zhihu.com/people/a1b2' };
export const anonymous = { id: '0', url_token: '', name: '匿名用户', type: 'people', url: 'https://www.zhihu.com/people/0' };

export const rawAnswer = (over: Record<string, unknown> = {}) => ({
  type: 'answer',
  id: '2119035925321750001',
  url: 'https://www.zhihu.com/question/12994677000/answer/2119035925321750001',
  question: { type: 'question', id: '12994677000', title: '怎样挑一口好锅？' },
  author,
  voteup_count: 52,
  created_time: 1735689600,
  updated_time: 1735689600,
  is_copyable: true,
  content: '<p>先看锅底。</p>',
  ...over,
});

export const rawArticle = (over: Record<string, unknown> = {}) => ({
  type: 'article',
  id: '900100200300400500',
  url: 'https://zhuanlan.zhihu.com/p/900100200300400500',
  title: '炒锅选购指南',
  author,
  voteup_count: 8,
  created: 1735689600,
  updated: 1735776000,
  content: '<p>正文</p>',
  ...over,
});

export const rawPin = (over: Record<string, unknown> = {}) => ({
  type: 'pin',
  id: '2070126308324010001',
  url: 'https://www.zhihu.com/pin/2070126308324010001?native=0',
  author,
  like_count: 3,
  created: 1735689600,
  content: [
    { type: 'text', title: '', content: '<p>今天把锅开好了，<br/>放了点油。</p>' },
    { type: 'image', url: 'https://pic3.zhimg.com/100/v2-aa_720w.jpg', original_url: 'https://pica.zhimg.com/v2-aa.jpg?source=x', width: 10, height: 10 },
  ],
  ...over,
});

export const rawZvideo = (over: Record<string, unknown> = {}) => ({
  type: 'zvideo',
  id: '1320000000000000001',
  url: 'https://www.zhihu.com/zvideo/1320000000000000001',
  title: '三分钟学会开锅',
  description: '一口锅的开始 <3',
  image_url: 'https://pic1.zhimg.com/v2-cover.jpg',
  author,
  voteup_count: 7,
  published_at: 1735689600,
  ...over,
});

export const activity = (verb: string, time: number, target: unknown, over: Record<string, unknown> = {}) => ({
  id: `${time}000`,
  type: 'feed',
  verb,
  created_time: time,
  is_sticky: false,
  target,
  ...over,
});
