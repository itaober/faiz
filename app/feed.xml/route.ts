import dayjs from 'dayjs';
import { Feed } from 'feed';
import { marked } from 'marked';
import { resolveAssetSrc } from '@/lib/assets';
import { RSS_FEED_PATH } from '@/lib/constants/seo';
import { newestFirst } from '@/lib/created-time';
import { getMetaInfo, getPostIndexInfo, type PostIndex } from '@/lib/data/data';
import { getPostMDX } from '@/lib/data/mdx';
import { memoDate } from '@/lib/data/memo-list';
import { getMemos, type MemoList } from '@/lib/data/memos';
import { mdxTodoListsToMarkdown } from '@/lib/mdx-editing';
import { mdxImagesToMarkdown } from '@/lib/post-images';

// RSS readers poll this often, and building it reads each listed post's MDX. The
// write path already calls revalidatePath('/feed.xml').
export const revalidate = 300;

// Readers keep what they have already fetched, so the feed only carries recent
// items: the newest posts, plus the memos getMemos() returns (latest two months).
const FEED_POST_LIMIT = 20;

interface IFeedItem {
  title: string;
  id: string;
  link: string;
  date: Date;
  content: string;
  category?: { name: string }[];
}

/** Feed readers resolve relative URLs against the feed, so asset keys become absolute URLs. */
const resolveMarkdownImages = (markdown: string) =>
  markdown.replace(
    /!\[((?:\\.|[^\\\]\n])*)\]\(([^)\s]+)\)/g,
    (_, alt: string, src: string) => `![${alt}](${resolveAssetSrc(src)})`,
  );

/** Stored content carries MDX components; marked would pass them through raw. */
const toFeedHtml = (content: string) =>
  marked(resolveMarkdownImages(mdxImagesToMarkdown(mdxTodoListsToMarkdown(content))));

const createPostFeedItems = async (
  postList: PostIndex,
  feedDomain: string,
): Promise<IFeedItem[]> => {
  // The index lists pinned posts first, so order by date before cutting.
  const latestPosts = [...postList].sort(newestFirst(postList)).slice(0, FEED_POST_LIMIT);

  const items = await Promise.all(
    latestPosts.map(async (post): Promise<IFeedItem | null> => {
      const mdx = await getPostMDX(post);
      if (!mdx) {
        return null;
      }

      const { slug, title, createdTime, tags } = post;
      return {
        title,
        id: `${feedDomain}/posts/${slug}`,
        link: `${feedDomain}/posts/${slug}`,
        date: dayjs(createdTime).toDate(),
        category: tags.map(tag => ({ name: tag })),
        content: await toFeedHtml(mdx.content),
      };
    }),
  );

  return items.filter((item): item is IFeedItem => item !== null);
};

const groupMemosByDate = (memoList: MemoList, today: string) => {
  const memosByDate = new Map<string, MemoList>();

  for (const memo of memoList) {
    const dateStr = memoDate(memo);
    if (dateStr >= today) continue;

    const memos = memosByDate.get(dateStr);
    if (memos) {
      memos.push(memo);
    } else {
      memosByDate.set(dateStr, [memo]);
    }
  }

  return Array.from(memosByDate.entries());
};

const createMemoFeedItems = async (
  memoList: MemoList,
  feedDomain: string,
): Promise<IFeedItem[]> => {
  if (memoList.length === 0) {
    return [];
  }

  const today = dayjs().format('YYYY-MM-DD');

  return Promise.all(
    groupMemosByDate(memoList, today).map(async ([dateStr, memos]) => {
      const byTime = newestFirst(memos);
      const sortedMemos = [...memos].sort((a, b) => byTime(b, a));

      const mergedContent = await Promise.all(
        sortedMemos.map(async memo => {
          const time = dayjs(memo.createdTime).format('HH:mm');
          const photos = memo.images.map(src => `![](${src})`).join('\n\n');
          // Apart from the text, whose last block (an unclosed fence, say) could swallow them.
          const [text, images] = await Promise.all([toFeedHtml(memo.content), toFeedHtml(photos)]);
          return `<p><strong>${time}</strong></p>${text}${images}`;
        }),
      );

      return {
        title: `Memos #${dateStr}`,
        // Subscribers already hold entries under this id; changing it re-posts them all.
        id: `${feedDomain}/memos#${dateStr}`,
        // Unique per day: readers that key on the link would collapse days sharing one.
        link: `${feedDomain}/memos/${dateStr}`,
        date: dayjs(dateStr).add(1, 'day').startOf('day').toDate(),
        category: [{ name: 'memo' }],
        content: mergedContent.join('<hr/>'),
      };
    }),
  );
};

export async function GET() {
  const [metaInfo, postList, memoList] = await Promise.all([
    getMetaInfo(),
    getPostIndexInfo(),
    getMemos(),
  ]);

  if (!metaInfo?.site || !postList) {
    return new Response('Internal Server Error', { status: 500 });
  }

  const feedDomain = metaInfo.site;

  const avatar = metaInfo?.avatar ? resolveAssetSrc(metaInfo.avatar) : undefined;
  const avatarUrl = avatar?.startsWith('/') ? `${feedDomain}${avatar}` : avatar;

  const feed = new Feed({
    title: metaInfo?.name,
    description: metaInfo?.bio,
    id: feedDomain,
    link: feedDomain,
    language: 'zh-CN',
    // Emits <atom:link rel="self">, which aggregators use to canonicalise the
    // feed they are subscribed to.
    feedLinks: { rss: `${feedDomain}${RSS_FEED_PATH}` },
    image: avatarUrl,
    favicon: avatarUrl,
    copyright: `All rights reserved ${dayjs().format('YYYY')}, ${metaInfo?.name}.`,
    author: {
      name: metaInfo?.name,
      link: feedDomain,
    },
  });

  const [postFeedItems, memoFeedItems] = await Promise.all([
    createPostFeedItems(postList, feedDomain),
    createMemoFeedItems(memoList ?? [], feedDomain),
  ]);

  const feedItems = [...postFeedItems, ...memoFeedItems].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );

  // Add items to feed
  for (const item of feedItems) {
    feed.addItem({
      ...item,
      author: [{ name: metaInfo?.name, link: feedDomain }],
    });
  }

  return new Response(feed.rss2(), {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
}
