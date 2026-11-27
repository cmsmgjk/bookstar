// Supabase(PostgREST) 읽기 전용 호출. 마지막으로 받은 데이터는 기기에 저장해 두고,
// 네트워크가 끊기면 그것을 보여 준다.

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_KEY;

async function get(path, cacheKey) {
  try {
    const res = await fetch(`${URL}/rest/v1/${path}`, { headers: { apikey: KEY } });
    if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
    const data = await res.json();
    try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
    return data;
  } catch (err) {
    const cached = localStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
    throw err;
  }
}

export async function loadBooks() {
  const rows = await get(
    'story_books?select=*,story_chapters(count)&published=eq.true&order=sort.asc',
    'cache:books',
  );
  return rows.map((b) => ({ ...b, chapterCount: b.story_chapters?.[0]?.count ?? 0 }));
}

export function loadChapters(bookId) {
  return get(
    `story_chapters?select=idx,title,body&book_id=eq.${encodeURIComponent(bookId)}&order=idx.asc`,
    `cache:chapters:${bookId}`,
  );
}
