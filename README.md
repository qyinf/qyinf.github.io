# 柒羽的技术博客

基于 Astro 的个人技术博客。文章通过首页的 Read the blog 进入。首页和文章页的小黑会在悬停时随机播放动画，并在鼠标移开后停止。

## 本地预览

使用 Node.js 24，在项目目录运行以下命令。

```sh
npm ci
npm run dev
```

默认地址为 [localhost:4321](http://localhost:4321/)。静态构建使用 `npm run build`，输出到 `dist/`。使用 `npm run check` 检查类型。

## 维护内容

- 站名和站点描述在 `src/site.ts`，首页简介在 `src/pages/index.astro`。
- 以后将 `.md` 或 `.mdx` 文件放进 `src/content/posts/` 即可发文。建议用短英文文件名作为链接。文章需要 `title`、`description`、`date`，日期格式为 `YYYY-MM-DD`。可选字段为 `tags` 和 `draft`。设置 `draft: true` 后，文章不会出现在构建的列表或详情页。MDX 文件可以导入 Astro 组件。

### 用 VS Code 写作

1. 在 VS Code 打开 `qyinf-blog.code-workspace`，在 `src/content/posts/` 新建一个 `.md` 文件。
2. 在空文件里输入 `blogpost` 并按 Tab，填写标题和摘要，然后写正文。也可从命令面板的 **Insert Snippet** 选择「新建博客文章」。
3. 从 **Terminal → Run Task** 运行「预览博客」，打开 [本地预览](http://127.0.0.1:4323/)。首次在新电脑预览时，在仓库目录运行 `npm ci`。
4. 确认后，在 **源代码管理** 中暂存文章，提交并推送到 `main`。

### 写 LaTeX 公式

在 `.md` 或 `.mdx` 正文中使用 `$...$` 写行内公式。独立公式可以在一行写 `$$...$$`，也可以把两个 `$$` 放在各自的一行。

```markdown
行内公式 $E = mc^2$。

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$
```

公式由 KaTeX 在构建时渲染。要显示普通美元符号，可以写 `\$`。

## GitHub Pages

[站点](https://qyinf.github.io/) 对应 [qyinf/qyinf.github.io](https://github.com/qyinf/qyinf.github.io) 仓库。推送到 `main` 分支会自动构建并发布，也可在 **Actions → Deploy Astro to GitHub Pages** 手动运行。

工作流会读取仓库 **Settings → Pages** 中的配置，自动生成站点域名和资源路径。Pages 的发布来源设为 **GitHub Actions**。详情见 [Astro 的 GitHub Pages 部署指南](https://docs.astro.build/en/guides/deploy/github/)。

## 图片来源

- 首页壁纸来自 [《罗小黑战记》电视动画官网](https://luoxiaohei-movie.com/tv/)。网站使用其中无字的 `assets/img/main.jpg`，素材优化后位于 `public/luoxiaohei-tv-poster.webp`。
- 首页头像使用きんばくまん创作的 [普瑞赛斯 Q 版插画](https://www.pixiv.net/artworks/129218237)，素材优化后位于 `public/priestess-avatar.webp`。
- 文章壁纸使用 [《奥日与黑暗森林》官网截图图库](https://www.orithegame.com/blind-forest/) 的 [第四张截图](https://www.orithegame.com/wp-content/uploads/2021/08/screenshot_blind_forest_04.png)，素材优化后位于 `public/ori-blind-forest-waterfall.webp`。

小黑的静止图和随机播放的六段动画素材来自 [opensetk/dsh-xiaohei 的素材目录](https://github.com/opensetk/dsh-xiaohei/tree/2fc2610f341c9a17426804ccfd519dc0a2f18a2a/assets)。上游将这些素材标为仅供学习交流使用，见其 [素材来源说明](https://github.com/opensetk/dsh-xiaohei/blob/2fc2610f341c9a17426804ccfd519dc0a2f18a2a/README.md#素材来源)。
