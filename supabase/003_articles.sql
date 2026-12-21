-- =========================================================
-- Articles (blog) + cover image storage. Run after 002. Safe to re-run.
-- =========================================================

create table if not exists public.articles (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title         text not null check (length(title) between 3 and 160),
  category      text not null default 'Guides' check (length(category) <= 40),
  excerpt       text not null default '' check (length(excerpt) <= 400),
  body          text not null default '' check (length(body) <= 100000),
  cover_url     text check (cover_url is null or (cover_url ~ '^https://' and length(cover_url) <= 500)),
  read_minutes  int not null default 1 check (read_minutes between 1 and 120),
  status        text not null default 'draft' check (status in ('draft','published')),
  published_at  timestamptz,
  author_id     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists articles_pub_idx on public.articles(status, published_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists articles_touch on public.articles;
create trigger articles_touch before update on public.articles for each row execute function public.touch_updated_at();

alter table public.articles enable row level security;

-- Website visitors: published articles only, and only public columns.
drop policy if exists articles_public_read on public.articles;
create policy articles_public_read on public.articles for select to anon, authenticated
  using (status = 'published' and published_at <= now());
revoke all on public.articles from anon;
grant select (slug, title, category, excerpt, body, cover_url, read_minutes, published_at, updated_at) on public.articles to anon;
revoke truncate, references, trigger on public.articles from authenticated;

-- Admins: full control. Teachers: nothing beyond what the public sees.
drop policy if exists articles_admin_all on public.articles;
create policy articles_admin_all on public.articles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Cover images: public bucket (read by URL), only admins can upload/replace/delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('articles', 'articles', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists articles_img_insert on storage.objects;
create policy articles_img_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'articles' and public.is_admin());
drop policy if exists articles_img_update on storage.objects;
create policy articles_img_update on storage.objects for update to authenticated
  using (bucket_id = 'articles' and public.is_admin()) with check (bucket_id = 'articles' and public.is_admin());
drop policy if exists articles_img_delete on storage.objects;
create policy articles_img_delete on storage.objects for delete to authenticated
  using (bucket_id = 'articles' and public.is_admin());
