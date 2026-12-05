-- 별빛서재: 동화책 앱 테이블
-- CMSmosis의 기존 테이블과 섞이지 않도록 모두 story_ 접두사를 쓴다.

create table if not exists public.story_books (
  id          text primary key,              -- 주소에 쓰는 짧은 이름 (예: star-picker)
  title       text not null,
  author      text not null default '',
  summary     text not null default '',
  cover_image text,                          -- 표지 그림 주소 (없으면 색+이모지 표지)
  cover_color text not null default '#5B7CFA',
  cover_emoji text not null default '📖',
  sort        int  not null default 0,       -- 책장에 놓이는 순서
  folder      text not null default 'kids',  -- 책장 폴더: kids(어린이) / teen(청소년)
  published   boolean not null default true, -- false면 앱에 안 보임
  created_at  timestamptz not null default now()
);

create table if not exists public.story_chapters (
  id      bigint generated always as identity primary key,
  book_id text not null references public.story_books(id) on delete cascade,
  idx     int  not null,                     -- 0부터 시작하는 챕터 순서
  title   text not null,
  body    text not null default '',          -- 마크다운 본문
  unique (book_id, idx)
);

alter table public.story_books    enable row level security;
alter table public.story_chapters enable row level security;

-- 누구나 읽기만 가능. 쓰기는 대시보드/관리자 키로만.
drop policy if exists story_books_read on public.story_books;
create policy story_books_read on public.story_books
  for select to anon, authenticated using (published);

drop policy if exists story_chapters_read on public.story_chapters;
create policy story_chapters_read on public.story_chapters
  for select to anon, authenticated using (
    exists (select 1 from public.story_books b where b.id = book_id and b.published)
  );

grant select on public.story_books, public.story_chapters to anon, authenticated;
