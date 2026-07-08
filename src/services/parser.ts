import * as cheerio from 'cheerio';
import type { ForumCategory, ForumSection, Thread, ThreadData, Post, User } from '../types';

export function parseForumIndex(html: string): ForumCategory[] {
  const $ = cheerio.load(html);
  const categories: ForumCategory[] = [];

  $('#wrapper .bm').each((_, bm) => {
    const $bm = $(bm);
    const categoryTitle = $bm.find('.bm_h h2').text().trim() || $bm.find('.bm_h').text().trim();

    if (categoryTitle) {
      const sections: ForumSection[] = [];

      $bm.find('.bm_c a').each((_, a) => {
        const $a = $(a);
        const href = $a.attr('href');
        const name = $a.text().trim();

        if (href && name && href.includes('fid=')) {
          const idMatch = href.match(/fid=(\d+)/);
          const id = idMatch ? idMatch[1] : href;

          // Skip duplicates
          if (!sections.some(s => s.id === id)) {
            sections.push({
              id,
              name,
              url: href,
            });
          }
        }
      });

      if (sections.length === 0) {
        $bm.find('.bm_c li a').each((_, a) => {
          const $a = $(a);
          const href = $a.attr('href');
          const name = $a.text().trim();

          if (href && name && href.includes('fid=')) {
            const idMatch = href.match(/fid=(\d+)/);
            const id = idMatch ? idMatch[1] : href;

            if (!sections.some(s => s.id === id)) {
              sections.push({
                id,
                name,
                url: href,
              });
            }
          }
        });
      }

      if (sections.length > 0) {
        categories.push({
          name: categoryTitle,
          sections,
        });
      }
    }
  });

  // If the above selector didn't work, try alternative layout with .cat
  if (categories.length === 0) {
    $('.cat').each((_, cat) => {
      const $cat = $(cat);
      const categoryTitle = $cat.text().trim();
      const nextBm = $cat.next('.bm');

      if (nextBm.length) {
        const sections: ForumSection[] = [];

        nextBm.find('a').each((_, a) => {
          const $a = $(a);
          const href = $a.attr('href');
          const name = $a.text().trim();

          if (href && name && href.includes('fid=')) {
            const idMatch = href.match(/fid=(\d+)/);
            const id = idMatch ? idMatch[1] : href;

            if (!sections.some(s => s.id === id)) {
              sections.push({
                id,
                name,
                url: href,
              });
            }
          }
        });

        if (nextBm.find('.fl_row').length) {
          nextBm.find('.fl_row').each((_, row) => {
            const $row = $(row);
            const $a = $row.find('.fl_g a');
            const href = $a.attr('href');
            const name = $a.text().trim();

            if (href && name && href.includes('fid=')) {
              const idMatch = href.match(/fid=(\d+)/);
              const id = idMatch ? idMatch[1] : href;

              if (!sections.some(s => s.id === id)) {
                sections.push({
                  id,
                  name,
                  url: href,
                });
              }
            }
          });
        }

        if (sections.length > 0) {
          categories.push({
            name: categoryTitle,
            sections,
          });
        }
      }
    });
  }

  // Try one more selector for the main forum list
  if (categories.length === 0) {
    $('.forumlist').each((_, forumlist) => {
      const categoryTitle = 'Main Forum';
      const sections: ForumSection[] = [];

      $(forumlist).find('tr a').each((_, a) => {
        const $a = $(a);
        const href = $a.attr('href');
        const name = $a.text().trim();

        if (href && name && href.includes('fid=')) {
          const idMatch = href.match(/fid=(\d+)/);
          const id = idMatch ? idMatch[1] : href;

          if (!sections.some(s => s.id === id)) {
            sections.push({
              id,
              name,
              url: href,
            });
          }
        }
      });

      if (sections.length > 0) {
        categories.push({
          name: categoryTitle,
          sections,
        });
      }
    });
  }

  // Try another approach: find all links with fid or forum- in the whole page
  // Discuz! can have URLs like forum-{fid}-{page}.html or forum.php?mod=forumdisplay&fid=XXX
  if (categories.length === 0) {
    const sections: ForumSection[] = [];
    $('a').each((_, a) => {
      const href = $(a).attr('href');
      const name = $(a).text().trim();
      if (!href || !name || name.length === 0) return;

      let id: string | null = null;
      // Match format: forum.php?mod=...&fid=XXX
      const fidMatch = href.match(/fid=(\d+)/);
      if (fidMatch) {
        id = fidMatch[1];
      } else {
        // Match format: forum-{fid}-{page}.html
        const forumMatch = href.match(/forum-(\d+)-\d+\.html/);
        if (forumMatch) {
          id = forumMatch[1];
        }
      }

      if (id && !sections.some(s => s.id === id)) {
        sections.push({ id, name, url: href });
      }
    });

    if (sections.length > 0) {
      if (sections.length > 20) {
        const hotSections = sections.filter(s => s.name.includes('热门') || s.name.includes('新区'));
        const otherSections = sections.filter(s => !(s.name.includes('热门') || s.name.includes('新区')));

        if (hotSections.length > 0) {
          categories.push({ name: '热门新区', sections: hotSections });
        }
        if (otherSections.length > 0) {
          categories.push({ name: '论坛分区', sections: otherSections });
        }
      } else {
        categories.push({
          name: '论坛分区',
          sections,
        });
      }
    }
  }

  return categories.filter(c => c.sections.length > 0);
}

export function parseThreadList(html: string): Thread[] {
  const $ = cheerio.load(html);
  const threads: Thread[] = [];
  const addedIds = new Set<string>();

  const $searchItems = $('.slst li.pbw');
  if ($searchItems.length > 0) {
    $searchItems.each((_, item) => {
      const $item = $(item);
      const $a = $item.find('h3 a').first();
      const href = $a.attr('href');
      const title = $a.text().trim();
      const idFromAttr = $item.attr('id')?.trim();

      if (!href || !title) return;

      let id: string | null = idFromAttr || null;
      if (!id) {
        const tidMatch = href.match(/tid=(\d+)/);
        if (tidMatch) {
          id = tidMatch[1];
        } else {
          const threadMatch = href.match(/thread-(\d+)/);
          if (threadMatch) id = threadMatch[1];
        }
      }
      if (!id || addedIds.has(id)) return;

      const summaryText = $item.find('p.xg1').first().text().trim();
      const repliesMatch = summaryText.match(/(\d+)\s*个回复/);
      const viewsMatch = summaryText.match(/(\d+)\s*次查看/);
      const metaSpans = $item.find('p').last().find('span');
      const lastPostTime = metaSpans.eq(0).text().trim();
      const author = metaSpans.eq(1).text().trim();

      addedIds.add(id);
      threads.push({
        id,
        title,
        author,
        authorId: undefined,
        replies: repliesMatch ? parseInt(repliesMatch[1], 10) : 0,
        views: viewsMatch ? parseInt(viewsMatch[1], 10) : 0,
        lastPostTime,
        lastPostAuthor: '',
        url: href,
        isSticky: false,
        isClosed: false,
      });
    });

    return threads;
  }

  let $rows = $('tbody[id^=normalthread], tbody[id^=stickthread]');
  if ($rows.length === 0) {
    $rows = $('.threadlist tbody tr');
  }
  if ($rows.length === 0) {
    $rows = $('tbody tr');
  }
  if ($rows.length === 0) {
    $rows = $('.bm_c tr');
  }

  $rows.each((_, tr) => {
    const $tr = $(tr);

    let $a = $tr.find('.xst').first();
    if ($a.length === 0) {
      const $subject = $tr.find('.subject');
      if ($subject.length > 0) {
        $a = $subject.find('a').first();
      }
    }
    if ($a.length === 0) {
      $a = $tr.find('a').filter((_, link) => {
        const href = $(link).attr('href');
        return !!href && (href.includes('tid=') || href.includes('thread-'));
      }).first();
    }

    if (!$a || $a.length === 0) {
      return;
    }

    const title = $a.text().trim();
    const href = $a.attr('href');

    if (!title || !href || title.length < 2) return;

    let id: string | null = null;
    // Match format: viewthread.php?tid=XXX
    const tidMatch = href.match(/tid=(\d+)/);
    if (tidMatch) {
      id = tidMatch[1];
    } else {
      // Match format: thread-{tid}.html OR thread-{tid}-{page}.html OR thread-{tid}-{page}-{page}.html (static Discuz!)
      const threadMatch = href.match(/thread-(\d+)(-\d+)?(-\d+)?\.html/);
      if (threadMatch) {
        id = threadMatch[1];
      }
    }

    // If still no id but has thread- in url, extract first number as id
    if (!id && href.includes('thread-')) {
      const looseMatch = href.match(/thread-(\d+)/);
      if (looseMatch) {
        id = looseMatch[1];
      }
    }

    if (!id) {
      if (href.includes('thread-')) {
        const match = href.match(/thread-(\d+)/);
        if (match) {
          id = match[1];
        }
      } else if (href.includes('tid=')) {
        const match = href.match(/tid=(\d+)/);
        if (match) {
          id = match[1];
        }
      }
      if (!id) {
        return;
      }
    }

    const author = $tr.find('.by cite').first().text().trim();
    const authorId = undefined;

    const $num = $tr.find('.num').first();
    const repliesText = $num.find('a.xi2').text().trim() || $num.find('a').text().trim();
    const replies = repliesText ? parseInt(repliesText, 10) : 0;

    const viewsText = $num.find('em').text().trim();
    const views = viewsText ? parseInt(viewsText, 10) : 0;

    const $lastBy = $tr.find('.by').last().clone();
    const lastPostAuthor = $lastBy.find('cite').last().text().trim();
    $lastBy.find('cite').remove();
    const lastPostTime = $lastBy.text().replace(/\s+/g, ' ').trim();

    const isSticky = $tr.attr('id')?.startsWith('stickthread') || $tr.hasClass('sticky') || $tr.hasClass('thread_sticky');
    const isClosed = $tr.find('img[alt=closed]').length > 0;

    // Only add once per thread id
    if (!addedIds.has(id)) {
      addedIds.add(id);
      threads.push({
        id,
        title,
        author,
        authorId,
        replies,
        views,
        lastPostTime,
        lastPostAuthor,
        url: href,
        isSticky,
        isClosed,
      });
    }
  });

  if (threads.length === 0) {
    const fallbackIds = new Set<string>();
    $('a').each((_, link) => {
      const href = $(link).attr('href');
      const title = $(link).text().trim();
      if (!href || !title || title.length < 2) return;

      if (!href.includes('tid=') && !href.includes('thread-')) return;

      let id: string | null = null;
      const tidMatch = href.match(/tid=(\d+)/);
      if (tidMatch) {
        id = tidMatch[1];
      } else {
        const threadMatch = href.match(/thread-(\d+)/);
        if (threadMatch) id = threadMatch[1];
      }
      if (!id || fallbackIds.has(id)) return;

      fallbackIds.add(id);
      threads.push({
        id,
        title,
        author: '',
        authorId: undefined,
        replies: 0,
        views: 0,
        lastPostTime: '',
        lastPostAuthor: '',
        url: href,
        isSticky: false,
        isClosed: false,
      });
    });
  }

  return threads;
}

export function parseThread(html: string, currentPage: number): ThreadData {
  const $ = cheerio.load(html);
  const posts: Post[] = [];

  const title = $('#thread_subject').text().trim() || $('h1').first().text().trim();

  $('#postlist > div[id^=post_]').each((_, postEl) => {
    const $post = $(postEl);
    const postId = $post.attr('id')?.replace('post_', '') || '';
    if (!postId.match(/^\d+$/)) return;

    const $plhin = $post.find('.plhin');
    if ($plhin.length === 0) return;

    const floorText = $plhin.find('.pi em').first().text().trim();
    const floor = floorText ? parseInt(floorText, 10) : 0;

    const authorName = $plhin.find('.authi a.xw1').first().text().trim() || $plhin.find('.authi a').first().text().trim();
    const authorLink = $plhin.find('.authi a').first().attr('href');
    const authorUidMatch = authorLink ? authorLink.match(/uid-(\d+)/) : null;
    const authorUid = authorUidMatch ? authorUidMatch[1] : '';

    const avatarImg = $plhin.find('.avatar img').attr('src');

    const user: User = {
      username: authorName,
      uid: authorUid,
      avatar: avatarImg,
    };

    const $content = $plhin.find('.t_f').clone();
    $content.find('.pstatus').remove();
    const contentHtml = $content.html() || '';

    const postTime = $plhin.find('.authi em').text().trim().replace('发表于 ', '');

    posts.push({
      id: postId,
      author: user,
      content: contentHtml,
      postTime,
      floor,
    });
  });

  if (posts.length === 0) {
    let fallbackFloor = 0;
    $('.plhin').each((_, postEl) => {
      const $plhin = $(postEl);
      fallbackFloor++;

      const floorText = $plhin.find('.pi em').first().text().trim();
      const floor = floorText ? parseInt(floorText, 10) : fallbackFloor;

      const authorName = $plhin.find('.authi a.xw1').first().text().trim() || $plhin.find('.authi a').first().text().trim();
      const avatarImg = $plhin.find('.avatar img').attr('src');

      const user: User = {
        username: authorName,
        uid: '',
        avatar: avatarImg,
      };

      const $content = $plhin.find('.t_f');
      const contentHtml = $content.html() || '';

      const postTime = $plhin.find('.authi em').text().trim().replace('发表于 ', '');

      const pidMatch = $plhin.attr('id')?.match(/pid(\d+)/);
      const postId = pidMatch ? pidMatch[1] : floor.toString();

      posts.push({
        id: postId,
        author: user,
        content: contentHtml,
        postTime,
        floor,
      });
    });
  }

  let totalPages = 1;
  const $pagination = $('.pg');
  if ($pagination.length) {
    $pagination.find('a').each((_, link) => {
      const href = $(link).attr('href');
      if (!href) return;
      const pageMatch = href.match(/page=(\d+)/);
      if (pageMatch) {
        const pageNum = parseInt(pageMatch[1], 10);
        if (pageNum > totalPages) totalPages = pageNum;
      }
      const threadPageMatch = href.match(/thread-\d+-(\d+)/);
      if (threadPageMatch) {
        const pageNum = parseInt(threadPageMatch[1], 10);
        if (pageNum > totalPages) totalPages = pageNum;
      }
    });
    const lastPageLabel = $pagination.find('label span').text().trim();
    if (lastPageLabel) {
      const numMatch = lastPageLabel.match(/(\d+)/);
      if (numMatch) {
        totalPages = Math.max(totalPages, parseInt(numMatch[1], 10));
      }
    }
  }

  const tidMatch = html.match(/tid[=:]\s*['"]?(\d+)/) || html.match(/thread-(\d+)/);
  const id = tidMatch ? tidMatch[1] : 'unknown';

  const emptyPosts = posts.filter(p => !p.content || p.content.trim().length === 0);
  if (emptyPosts.length > 0) {
    console.warn(`[parseThread] ${emptyPosts.length} posts with empty content on page ${currentPage}:`, emptyPosts.map(p => `pid=${p.id} floor=${p.floor}`));
  }

  return {
    id,
    title,
    posts,
    totalPages,
    currentPage,
  };
}
