import { getCollection } from 'astro:content';
import { href } from './site';

export async function publishedPosts() {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  return posts.sort(
    (first, second) => second.data.date.valueOf() - first.data.date.valueOf(),
  );
}

export function postHref(id: string) {
  return href(`posts/${id.split('/').map(encodeURIComponent).join('/')}/`);
}
