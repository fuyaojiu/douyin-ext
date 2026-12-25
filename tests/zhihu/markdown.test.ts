// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { htmlToMarkdown, listImages, renderMarkdown } from '../../src/zhihu/markdown';
import { parseItem } from '../../src/zhihu/parse';
import { rawAnswer } from './fixtures';

const md = (html: string, files: Record<string, string> = {}) => htmlToMarkdown(html, new Map(Object.entries(files)));

describe('段落和行内样式', () => {
  it('段落之间空一行，空段落不留痕迹', () => {
    expect(md('<p>一</p><p class="ztext-empty-paragraph"><br/></p><p>二</p>')).toBe('一\n\n二');
  });

  it('段内换行保留；连续换行当作分段', () => {
    expect(md('<p>一<br/>二</p>')).toBe('一  \n二');
    expect(md('<p>一<br/><br/>二</p>')).toBe('一\n\n二');
  });

  it('粗体、斜体、行内代码、下划线', () => {
    expect(md('<p><b>粗</b>、<i>斜</i>、<code>a*b</code>、<u>线</u></p>')).toBe('**粗**、*斜*、`a*b`、<u>线</u>');
  });

  it('粗体两端的空格和标点移到外面，否则紧跟文字时不会显示成粗体', () => {
    expect(md('<p><b>先看锅底。</b>再看锅柄</p>')).toBe('**先看锅底**。再看锅柄');
    expect(md('<p>他说<b>“可以” </b>就走</p>')).toBe('他说“**可以**” 就走');
  });

  it('粗体里有成对的括号时不拆开，改用 HTML 标签', () => {
    expect(md('<p><b>重点（注意）</b>后面</p>')).toBe('<strong>重点（注意）</strong>后面');
    expect(md('<p>比如 <b>Ant Design [1]</b>里</p>')).toBe('比如 <strong>Ant Design \\[1\\]</strong>里');
    expect(md('<p><b>（整句都在括号里）</b>后面</p>')).toBe('（**整句都在括号里**）后面');
  });

  it('空的粗体不输出星号', () => {
    expect(md('<p>一<b> </b>二</p>')).toBe('一 二');
  });

  it('转义会被误当成格式的字符', () => {
    expect(md('<p>2*3*4 和 [注] 和 &lt;div&gt; 和 $5</p>')).toBe('2\\*3\\*4 和 \\[注\\] 和 \\<div\\> 和 \\$5');
    expect(md('<p># 不是标题</p><p>- 不是列表</p><p>1. 也不是</p>')).toBe('\\# 不是标题\n\n\\- 不是列表\n\n1\\. 也不是');
  });

  it('不在段落里的裸文字也保留', () => {
    expect(md('开头<p>一</p>结尾')).toBe('开头\n\n一\n\n结尾');
  });
});

describe('块级元素', () => {
  it('标题和分割线', () => {
    expect(md('<h2>第一节</h2><p>文</p><hr/><h3>小节</h3>')).toBe('## 第一节\n\n文\n\n---\n\n### 小节');
  });

  it('引用，多段也都带前缀', () => {
    expect(md('<blockquote>一<br/>二</blockquote>')).toBe('> 一  \n> 二');
    expect(md('<blockquote><p>一</p><p>二</p></blockquote>')).toBe('> 一\n>\n> 二');
  });

  it('列表和嵌套列表', () => {
    expect(md('<ul><li>锅</li><li>铲</li></ul>')).toBe('- 锅\n- 铲');
    expect(md('<ol><li>热锅</li><li>下油<ul><li>花生油</li></ul></li></ol>')).toBe('1. 热锅\n2. 下油\n   - 花生油');
  });

  it('代码块：保留缩进、换行和语言，去掉高亮标签', () => {
    expect(md('<div class="highlight"><pre><code class="language-js"><span class="kd">let</span> a = 1;\n  b &lt; 2;\n</code></pre></div>')).toBe('```js\nlet a = 1;\n  b < 2;\n```');
    expect(md('<div class="highlight"><pre><code class="language-text">x</code></pre></div>')).toBe('```\nx\n```');
  });

  it('代码里本身有三个反引号时，用更长的围栏', () => {
    expect(md('<pre><code class="language-text">```\nx\n```</code></pre>')).toBe('````\n```\nx\n```\n````');
  });

  it('表格', () => {
    expect(md('<table><tbody><tr><th>锅</th><th>价</th></tr><tr><td>铁|铸</td><td>99</td></tr></tbody></table>')).toBe('| 锅 | 价 |\n| --- | --- |\n| 铁\\|铸 | 99 |');
  });
});

describe('链接', () => {
  it('还原知乎包了一层的外链', () => {
    expect(md('<p><a href="https://link.zhihu.com/?target=https%3A//example.com/a%3Fb%3D1" class=" wrap external">官网</a></p>')).toBe('[官网](https://example.com/a?b=1)');
  });

  it('链接文字就是地址时直接写地址', () => {
    expect(md('<p><a href="https://link.zhihu.com/?target=https%3A//example.com/abc"><span class="invisible">https://</span><span class="visible">example.com/a</span><span class="invisible">bc</span><span class="ellipsis"></span></a></p>')).toBe('<https://example.com/abc>');
  });

  it('站内相对地址补全', () => {
    expect(md('<p><a class="member_mention" href="/people/abc">@某人</a></p>')).toBe('[@某人](https://www.zhihu.com/people/abc)');
  });

  it('地址里有括号或空格时用尖括号包住', () => {
    expect(md('<p><a href="https://example.com/a_(b)">词条</a></p>')).toBe('[词条](<https://example.com/a_(b)>)');
  });

  it('不是网页地址的链接只保留文字', () => {
    expect(md('<p><a href="javascript:alert(1)">点我</a></p>')).toBe('点我');
  });
});

describe('图片', () => {
  const lazy =
    '<figure data-size="normal"><noscript><img src="https://pica.zhimg.com/v2-1_b.jpg" data-original="https://pica.zhimg.com/v2-1_r.jpg"/></noscript>' +
    '<img src="data:image/svg+xml;utf8,&lt;svg&gt;&lt;/svg&gt;" class="lazy" data-original="https://pica.zhimg.com/v2-1_r.jpg" data-actualsrc="https://pica.zhimg.com/v2-1_b.jpg"/><figcaption>我的锅</figcaption></figure>';

  it('懒加载图片只算一张，取原图地址', () => {
    expect(listImages(lazy)).toEqual(['https://pica.zhimg.com/v2-1_r.jpg']);
  });

  it('已下载的指向本地文件，没下载到的保留网络地址', () => {
    expect(md(lazy, { 'https://pica.zhimg.com/v2-1_r.jpg': 'images/001.jpg' })).toBe('![我的锅](images/001.jpg)\n\n*我的锅*');
    expect(md(lazy)).toBe('![我的锅](https://pica.zhimg.com/v2-1_r.jpg)\n\n*我的锅*');
  });

  it('没有原图地址时用 src；同一张图只下载一次', () => {
    const html = '<figure><img src="https://pic1.zhimg.com/50/v2-2_720w.jpg?source=a"/></figure><p>文</p><figure><img src="https://pic1.zhimg.com/50/v2-2_720w.jpg?source=a"/></figure>';
    expect(listImages(html)).toEqual(['https://pic1.zhimg.com/50/v2-2_720w.jpg?source=a']);
  });

  it('公式写成 LaTeX，不当图片下载', () => {
    const html = '<p>由 <img src="https://www.zhihu.com/equation?tex=x%5E2" alt="x^2" eeimg="1"/> 得</p>';
    expect(md(html)).toBe('由 $x^2$ 得');
    expect(listImages(html)).toEqual([]);
  });

  it('视频保留封面和链接', () => {
    const html = '<a class="video-box" href="https://link.zhihu.com/?target=https%3A//www.zhihu.com/video/112" data-poster="https://pic4.zhimg.com/v2-p.jpeg"><img class="thumbnail" src="https://pic4.zhimg.com/v2-p.jpeg"><span class="content"><span class="url">https://www.zhihu.com/video/112</span></span></a>';
    expect(listImages(html)).toEqual(['https://pic4.zhimg.com/v2-p.jpeg']);
    expect(md(html, { 'https://pic4.zhimg.com/v2-p.jpeg': 'images/001.jpg' })).toBe('![视频封面](images/001.jpg)\n\n[▶ 观看视频](https://www.zhihu.com/video/112)');
  });
});

it('参考文献写成脚注', () => {
  const html = '<p>铁锅更好<sup data-text="锅具年鉴" data-url="https://example.com/y" data-numero="1" data-draft-type="reference">[1]</sup>。</p>';
  expect(md(html)).toBe('铁锅更好[^1]。\n\n[^1]: 锅具年鉴 <https://example.com/y>');
});

describe('renderMarkdown', () => {
  it('开头写明作者、原文链接、赞同数和时间', () => {
    const item = parseItem(rawAnswer({ question: { id: '12994677000', title: '锅："好"的标准' } }))!;
    expect(renderMarkdown(item, new Map())).toBe(
      [
        '---',
        'id: "answer:2119035925321750001"',
        'type: "回答"',
        'title: "锅：\\"好\\"的标准"',
        'author: "林溪"',
        'author_url: "https://www.zhihu.com/people/lin-xi"',
        'url: "https://www.zhihu.com/question/12994677000/answer/2119035925321750001"',
        'voteup: 52',
        'created: 2025-01-01',
        '---',
        '',
        '# 锅："好"的标准',
        '',
        '作者：[林溪](https://www.zhihu.com/people/lin-xi) · 52 赞同 · 2025-01-01 · [查看原文](https://www.zhihu.com/question/12994677000/answer/2119035925321750001)',
        '',
        '先看锅底。',
        '',
      ].join('\n'),
    );
  });

  it('禁止转载的加提示；匿名作者没有链接', () => {
    const item = parseItem(rawAnswer({ is_copyable: false, author: { id: '0', name: '匿名用户', url_token: '' } }))!;
    const out = renderMarkdown(item, new Map());
    expect(out).toContain('no_reprint: true');
    expect(out).toContain('> 作者已设置禁止转载，仅供自己离线阅读。');
    expect(out).toContain('作者：匿名用户 ·');
    expect(out).not.toContain('author_url');
  });
});
