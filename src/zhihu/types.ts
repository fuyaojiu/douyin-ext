export type ItemKind = 'answer' | 'article' | 'pin' | 'zvideo';

export interface ExportItem {
  // 类型 + id，例如 answer:123，用来判断是否已导出
  key: string;
  kind: ItemKind;
  title: string;
  author: { name: string; url: string | null };
  url: string;
  createdAt: number | null;
  voteup: number;
  noReprint: boolean;
  // 正文 HTML；想法和视频也先拼成 HTML，后面只走一条转换路径
  html: string;
}

export interface CollectionInfo { id: string; title: string; count: number }

// item 为 null：内容已删除，或是不支持的类型
export interface UpvoteEntry { id: string; time: number; sticky: boolean; item: ExportItem | null }
