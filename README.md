# 柒羽的技术博客

基于 Astro 的个人技术博客。首页展示项目和最近发布的文章，文章归档当前为空。

## 本地预览

使用 Node.js 24，在项目目录运行以下命令。

```sh
npm ci
npm run dev
```

默认地址为 [localhost:4321](http://localhost:4321/)。静态构建使用 `npm run build`，输出到 `dist/`。使用 `npm run check` 检查类型。

## 维护内容

- 站名和站点描述在 `src/site.ts`，首页简介在 `src/pages/index.astro`。
- 项目数据在 `src/projects.ts`。修改项目列表会同步更新首页、项目归档和项目详情页。
- 以后将 `.md` 或 `.mdx` 文件放进 `src/content/posts/` 即可发文。建议用短英文文件名作为链接。文章需要 `title`、`description`、`date`，日期格式为 `YYYY-MM-DD`。可选字段为 `tags` 和 `draft`。设置 `draft: true` 后，文章不会出现在构建的列表或详情页。MDX 文件可以导入 Astro 组件。

## GitHub Pages

[站点](https://qyinf.github.io/) 对应 [qyinf/qyinf.github.io](https://github.com/qyinf/qyinf.github.io) 仓库。推送到 `main` 分支会自动构建并发布，也可在 **Actions → Deploy Astro to GitHub Pages** 手动运行。

工作流会读取仓库 **Settings → Pages** 中的配置，自动生成站点域名和资源路径。Pages 的发布来源设为 **GitHub Actions**。详情见 [Astro 的 GitHub Pages 部署指南](https://docs.astro.build/en/guides/deploy/github/)。

## 图片来源

首页使用《罗小黑战记》的一张电影剧照，已转为 WebP 以减小体积。原图位于 [T&B Media Global 的影片介绍页](https://www.tandbmediaglobal.com/legend-of-hei) 的预告片下方。素材文件为 `public/legend-of-hei.webp`。来源页未标注这张剧照的开放使用许可。

互动 Logo 的静止图、「打招呼」和「玩嘿咻」动画来自 [opensetk/dsh-xiaohei 的素材目录](https://github.com/opensetk/dsh-xiaohei/tree/2fc2610f341c9a17426804ccfd519dc0a2f18a2a/assets)。上游将这些素材标为仅供学习交流使用，见其 [素材来源说明](https://github.com/opensetk/dsh-xiaohei/blob/2fc2610f341c9a17426804ccfd519dc0a2f18a2a/README.md#素材来源)。
