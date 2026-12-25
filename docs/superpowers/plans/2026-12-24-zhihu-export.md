# 知乎内容导出 实现计划

设计：`docs/superpowers/specs/2026-12-24-zhihu-export-design.md`

## 约束

- 先写测试并确认因预期原因失败，再写实现；测试只验证对外行为
- 运行时依赖仍只有 preact；测试用 jsdom 提供 DOM
- 抖音部分的现有测试必须全部通过，抖音页面行为不变
- 不伪造签名；只读，不对知乎账号做任何写操作

## 任务

| # | 内容 | 涉及文件 | 验收 |
|---|---|---|---|
| 1 | 内容解析、转 Markdown、文件名 | `src/zhihu/{parse,markdown,names}.ts` | 覆盖实测见到的标签：图片（含懒加载）、代码块、列表、引用、表格、外链、视频、公式、脚注、想法的块结构 |
| 2 | 落盘和导出记录 | `src/zhihu/{export-dir,export-index,save-item}.ts` | 图片失败保留网络地址并可补；重名加编号；不覆盖已有文件 |
| 3 | 旁听和数据来源 | `src/zhihu/page/*`、`src/zhihu/{api,feed}.ts` | 只转发本人的两个接口；content 就绪前的数据不丢 |
| 4 | 导出任务 | `src/zhihu/export-job.ts`，`src/content/{job-runner,lease}.ts`、`src/background/index.ts`、`src/shared/*` 小改 | 暂停续跑、增量、点赞进度规则、风控退避；抖音和知乎任务互不打断 |
| 5 | 面板和构建 | `src/zhihu/ui/*`、`src/zhihu/{deps,index}`、`public/manifest.json`、`scripts/build.mjs`、`dev/zhihu.*` | 开发预览里能走完整流程 |
| 6 | 真实验证 | — | 用用户本人的收藏和点赞跑一遍，抽查 Markdown 和图片 |
| 7 | 文档 | `README.md`、`CHANGELOG.md` | 说明安装、使用、限制 |
