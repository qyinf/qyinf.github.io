export const projects = [
  {
    slug: 'cuda-microbenchmarks',
    title: 'CUDA 微基准实验',
    summary: '用小型 kernel 观察 GPU 内存访问，比较读写方式对吞吐的影响。',
    icon: 'chip',
    status: '计划中',
    tags: ['CUDA', 'Nsight Compute'],
    scope: '从全局显存、共享内存和寄存器之间的数据移动入手。每次只改变一个条件，例如访问步长或线程块大小。',
    verification: '计划用 CPU 参考实现核对输出，用 CUDA events 计时，并结合 Nsight Compute 观察实际吞吐与访存行为。',
    results: '代码与实验数据待发布。',
  },
  {
    slug: 'inference-profiling',
    title: '推理性能观测',
    summary: '拆分大模型推理的耗时，观察批大小与上下文长度如何改变延迟。',
    icon: 'activity',
    status: '计划中',
    tags: ['AI Infra', '推理优化'],
    scope: '选择一套推理服务作为基线，记录请求参数、硬件和软件版本，比较不同负载下的首 token 延迟和生成速度。',
    verification: '计划固定模型与硬件，完成预热后重复测量，报告尾延迟与吞吐，同时记录测试参数。',
    results: '测量脚本与基线结果待发布。',
  },
  {
    slug: 'tech-notes',
    title: '个人技术博客',
    summary: '一个用 Astro 搭建的技术站，收录项目、实验记录与问题笔记。',
    icon: 'code',
    status: '已实现',
    tags: ['Astro', 'GitHub Pages'],
    scope: '用 Astro 生成首页、文章归档和项目详情页。文章使用 Markdown 或 MDX 管理，静态站点可以通过 GitHub Actions 发布。',
    verification: '使用 Astro 类型检查和静态构建验证源文件，检查首页、文章归档、项目详情及 GitHub Pages 子路径下的资源与导航。',
    results: '页面与发布工作流已实现。源码链接将在绑定公开仓库后添加。',
  },
] as const;

export type Project = (typeof projects)[number];
