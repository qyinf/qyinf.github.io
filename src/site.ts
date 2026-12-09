export const site = {
  name: '柒羽的技术博客',
  description: '柒羽的个人技术博客。关注 AI Infrastructure、GPU 计算与高效模型推理。',
  topics: ['CUDA', 'AI Infra', '推理优化'],
};

export function href(path = '') {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}

export function formatDate(date: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
