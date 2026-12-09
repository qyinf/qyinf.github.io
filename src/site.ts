export const site = {
  name: '柒羽的技术博客',
  description: '我的技术博客，记录 CUDA、AI Infra 与推理优化中的问题、实验和结论。',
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
