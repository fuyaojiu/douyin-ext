// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ApiError } from '../../src/shared/api-error';
import type { StepOutcome } from '../../src/shared/types';
import { createExportDir } from '../../src/zhihu/export-dir';
import { createExportJob, type ExportJob, type ExportSelection } from '../../src/zhihu/export-job';
import { parseItem } from '../../src/zhihu/parse';
import type { ExportItem, UpvoteEntry } from '../../src/zhihu/types';
import { rawAnswer } from './fixtures';
import { createMemoryDir } from './memory-dir';

const item = (id: string, over: Record<string, unknown> = {}): ExportItem => parseItem(rawAnswer({ id, question: { id: '1', title: `问题${id}` }, ...over }))!;
const withImage = (id: string) => item(id, { content: '<figure><img data-original="https://pic1.zhimg.com/a.jpg"/></figure>' });
const vote = (time: number, over: Partial<UpvoteEntry> = {}): UpvoteEntry => ({ id: String(time), time, sticky: false, item: item(String(time)), ...over });
const collection = (id: string, title: string) => ({ id, title, count: 0 });

let mem: ReturnType<typeof createMemoryDir>;
let collections: Record<string, (ExportItem | null)[][]>;
let totals: Record<string, number>;
// 页面目前已加载的赞同记录，和往下翻才会出现的各页
let loaded: UpvoteEntry[];
let morePages: UpvoteEntry[][];
let fetchItems: ReturnType<typeof vi.fn<(id: string, offset: number) => Promise<{ items: (ExportItem | null)[]; isEnd: boolean; total: number; nextOffset: number }>>>;
let loadUpvotes: ReturnType<typeof vi.fn<() => Promise<'more' | 'end' | 'stalled' | 'hidden'>>>;
let fetchImage: ReturnType<typeof vi.fn<(url: string) => Promise<Blob>>>;

beforeEach(() => {
  mem = createMemoryDir('知乎导出');
  collections = {};
  totals = {};
  loaded = [];
  morePages = [];
  fetchItems = vi.fn(async (id, offset) => {
    const pages = collections[id];
    const n = offset / 20;
    return { items: pages[n], isEnd: n === pages.length - 1, total: totals[id] ?? pages.flat().length, nextOffset: offset + 20 };
  });
  loadUpvotes = vi.fn(async () => {
    const next = morePages.shift();
    if (!next) return 'end';
    loaded.push(...next);
    return 'more';
  });
  fetchImage = vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }));
});

function start(selection: Partial<ExportSelection>): ExportJob {
  const job = createExportJob({ api: { fetchItems }, page: { upvote: (i) => loaded[i], loadUpvotes }, fetchImage, sleep: async () => {}, now: () => 0 });
  job.configure(createExportDir(mem.handle), { collections: [], upvotes: false, ...selection });
  return job;
}

async function run(job: ExportJob, until: (o: StepOutcome) => boolean = (o) => o.kind !== 'continue'): Promise<StepOutcome> {
  await job.prepare();
  for (let i = 0; i < 500; i++) {
    const outcome = await job.step();
    if (until(outcome)) return outcome;
  }
  throw new Error('never finished');
}
const articles = () => mem.files().filter((f) => f.endsWith('index.md'));

describe('收藏', () => {
  it('逐页导出勾选的收藏夹', async () => {
    collections = { 1: [[item('11'), item('12')], [item('13')]], 2: [[item('21')]] };
    const job = start({ collections: [collection('1', '菜谱'), collection('2', '锅/铲')] });
    expect(await run(job)).toEqual({ kind: 'done' });
    expect(articles()).toEqual(['收藏/菜谱/林溪/问题11/index.md', '收藏/菜谱/林溪/问题12/index.md', '收藏/菜谱/林溪/问题13/index.md', '收藏/锅 铲/林溪/问题21/index.md']);
    expect(job.progress()).toMatchObject({ status: 'done', saved: 4, skipped: 0 });
  });

  it('同一篇在两个收藏夹里时各存一份', async () => {
    collections = { 1: [[item('11')]], 2: [[item('11')]] };
    await run(start({ collections: [collection('1', '甲'), collection('2', '乙')] }));
    expect(articles()).toHaveLength(2);
  });

  it('再次导出只补新增的', async () => {
    collections = { 1: [[item('11')]] };
    const selection = { collections: [collection('1', '菜谱')] };
    await run(start(selection));
    collections = { 1: [[item('12'), withImage('11')]] };
    const again = start(selection);
    await run(again);
    expect(again.progress()).toMatchObject({ saved: 1, skipped: 1 });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('统计拿不到的条数：接口没返回的，加上不支持的类型', async () => {
    collections = { 1: [[item('11'), null]] };
    totals = { 1: 5 };
    const job = start({ collections: [collection('1', '菜谱')] });
    await run(job);
    expect(job.progress().unavailable).toBe(4);
  });
});

describe('赞同', () => {
  it('从新到旧一直翻到底', async () => {
    loaded = [vote(300)];
    morePages = [[vote(200)], [], [vote(100)]];
    await run(start({ upvotes: true }));
    expect(articles()).toEqual(['赞同/林溪/问题100/index.md', '赞同/林溪/问题200/index.md', '赞同/林溪/问题300/index.md']);
  });

  it('完整导出过一次后，再次导出翻到上次的位置就停', async () => {
    loaded = [vote(300), vote(200)];
    await run(start({ upvotes: true }));
    loaded = [vote(400), vote(300), vote(200)];
    morePages = [[vote(100)]];
    loadUpvotes.mockClear();
    const again = start({ upvotes: true });
    expect(await run(again)).toEqual({ kind: 'done' });
    expect(again.progress().saved).toBe(1);
    expect(loadUpvotes).not.toHaveBeenCalled();
  });

  it('上次中途停下的，再次导出要继续往前翻，不能漏掉更早的', async () => {
    loaded = [vote(300)];
    morePages = [[vote(200)]];
    const first = start({ upvotes: true });
    await run(first, () => first.progress().saved === 1);
    await first.pause();

    loaded = [vote(300)];
    morePages = [[vote(200)], [vote(100)]];
    await run(start({ upvotes: true }));
    expect(articles()).toHaveLength(3);
  });

  it('置顶的旧动态不会让增量导出提前停下', async () => {
    loaded = [vote(300)];
    await run(start({ upvotes: true }));
    loaded = [vote(50, { sticky: true }), vote(400), vote(300)];
    const again = start({ upvotes: true });
    await run(again);
    expect(articles()).toContain('赞同/林溪/问题400/index.md');
  });

  it('已删除的内容跳过并计数', async () => {
    loaded = [vote(300, { item: null }), vote(200)];
    const job = start({ upvotes: true });
    await run(job);
    expect(job.progress()).toMatchObject({ saved: 1, unavailable: 1 });
  });

  it('标签页在后台时继续等，并给出提示；回到前台后提示消失', async () => {
    loaded = [];
    loadUpvotes.mockResolvedValueOnce('hidden');
    morePages = [[vote(100)]];
    const job = start({ upvotes: true });
    await job.prepare();
    expect(await job.step()).toEqual({ kind: 'continue' });
    expect(job.progress().needsForeground).toBe(true);
    await run(job);
    expect(job.progress()).toMatchObject({ needsForeground: false, saved: 1 });
  });

  it('页面加载不出更多时退避重试', async () => {
    loadUpvotes.mockResolvedValueOnce('stalled');
    expect(await run(start({ upvotes: true }))).toEqual({ kind: 'retry' });
  });
});

describe('出错和续跑', () => {
  it('被限流时退避重试，之后从同一页继续', async () => {
    collections = { 1: [[item('11')]] };
    fetchItems.mockRejectedValueOnce(new ApiError('risk', 'HTTP 403'));
    const job = start({ collections: [collection('1', '菜谱')] });
    expect(await run(job)).toEqual({ kind: 'retry' });
    expect(await run(job)).toEqual({ kind: 'done' });
    expect(articles()).toHaveLength(1);
  });

  it('未登录时停下并说明', async () => {
    fetchItems.mockRejectedValueOnce(new ApiError('not_logged_in', 'HTTP 401'));
    expect(await run(start({ collections: [collection('1', '菜谱')] }))).toEqual({ kind: 'fatal', message: '请先登录知乎' });
  });

  it('文件夹授权失效时说明原因；恢复后接着导出，图片不缺', async () => {
    collections = { 1: [[withImage('11')]] };
    const job = start({ collections: [collection('1', '菜谱')] });
    await job.prepare();
    mem.failWritesWith(new DOMException('not allowed', 'NotAllowedError'));
    const outcome = await run(job);
    expect(outcome).toMatchObject({ kind: 'fatal', message: expect.stringContaining('重新选择文件夹') });
    await job.pause();
    mem.failWritesWith(null);
    expect(await run(job)).toEqual({ kind: 'done' });
    expect(await mem.read('收藏/菜谱/林溪/问题11/index.md')).toContain('![](images/001.jpg)');
  });

  it('一篇还没存完时，图片数就已经在涨', async () => {
    collections = { 1: [[withImage('11')]] };
    const job = start({ collections: [collection('1', '菜谱')] });
    await run(job, () => job.progress().images === 1);
    expect(job.progress().saved).toBe(0);
    await run(job);
    expect(job.progress()).toMatchObject({ saved: 1, images: 1 });
  });

  it('没下载到的图片计数，下次导出时自动补上', async () => {
    collections = { 1: [[withImage('11')]] };
    fetchImage.mockRejectedValue(new Error('offline'));
    const first = start({ collections: [collection('1', '菜谱')] });
    await run(first);
    expect(first.progress()).toMatchObject({ saved: 1, images: 0, missingImages: 1 });

    fetchImage.mockReset().mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    const again = start({ collections: [collection('1', '菜谱')] });
    await run(again);
    expect(again.progress()).toMatchObject({ saved: 0, images: 1, missingImages: 0 });
    expect(await mem.read('收藏/菜谱/林溪/问题11/index.md')).toContain('![](images/001.jpg)');
  });

  it('导出记录丢失后重新导出，不产生重复文件夹', async () => {
    collections = { 1: [[item('11')]] };
    await run(start({ collections: [collection('1', '菜谱')] }));
    await createExportDir(mem.handle).write(['_导出记录.json'], '');
    const again = start({ collections: [collection('1', '菜谱')] });
    await run(again);
    expect(articles()).toEqual(['收藏/菜谱/林溪/问题11/index.md']);
    expect(again.progress()).toMatchObject({ saved: 0, skipped: 1 });
  });

  it('上一步还没做完时又收到 tick，不会同时处理两份', async () => {
    collections = { 1: [[item('11')], [item('12')]] };
    const job = start({ collections: [collection('1', '菜谱')] });
    await job.prepare();
    await Promise.all([job.step(), job.step(), job.step()]);
    expect(fetchItems).toHaveBeenCalledTimes(1);
  });
});
