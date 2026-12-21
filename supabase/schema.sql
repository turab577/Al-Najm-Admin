-- =========================================================
-- Al-Najm Academy Admin: schema, roles and Row Level Security
-- Run once in Supabase Dashboard -> SQL Editor.
-- =========================================================

create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('admin', 'teacher');
exception when duplicate_object then null; end $$;

-- ---------- Tables ----------

-- One row per login (admin or teacher). Linked 1:1 to auth.users.
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  email       text unique,
  phone       text,
  gender      text check (gender in ('male','female')),
  role        public.app_role not null default 'teacher',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.students (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  email         text,
  phone         text,
  guardian_name text,
  country       text,
  timezone      text,
  notes         text,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- A recurring class between one teacher and one student, with its Zoom link.
create table if not exists public.classes (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  course         text,
  teacher_id     uuid references public.profiles(id) on delete set null,
  student_id     uuid not null references public.students(id) on delete cascade,
  days           text[] not null default '{}',          -- e.g. {Mon,Wed,Fri}
  start_time     time,
  duration_min   int not null default 30,
  timezone       text default 'Asia/Karachi',
  zoom_link      text,
  zoom_meeting_id text,
  zoom_passcode  text,
  status         text not null default 'active' check (status in ('active','paused','ended')),
  created_at     timestamptz not null default now()
);

-- Monthly fee records per student. Admin only.
create table if not exists public.fees (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  class_id    uuid references public.classes(id) on delete set null,
  month       date not null,                             -- first day of the month
  amount      numeric(10,2) not null check (amount >= 0),
  currency    text not null default 'USD',
  status      text not null default 'pending' check (status in ('pending','paid','overdue','waived')),
  paid_on     date,
  method      text,
  notes       text,
  created_at  timestamptz not null default now()
);

-- Attendance log, written by the teacher after each class.
create table if not exists public.class_sessions (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.classes(id) on delete cascade,
  session_date date not null default current_date,
  status       text not null default 'attended'
               check (status in ('attended','student_absent','teacher_absent','cancelled')),
  notes        text,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists classes_teacher_idx  on public.classes(teacher_id);
create index if not exists classes_student_idx  on public.classes(student_id);
create index if not exists fees_student_idx     on public.fees(student_id);
create index if not exists sessions_class_idx   on public.class_sessions(class_id);

-- ---------- Helpers ----------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.is_active_teacher()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- New auth user -> profile row. Role comes from app_metadata, which only the
-- service role (our server) can set, so nobody can sign up as admin.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce((new.raw_app_meta_data->>'role')::public.app_role, 'teacher')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Teachers may change only the Zoom details of their own classes.
create or replace function public.set_class_link(p_class uuid, p_link text, p_meeting text, p_pass text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.classes
     set zoom_link = p_link, zoom_meeting_id = p_meeting, zoom_passcode = p_pass
   where id = p_class
     and (teacher_id = auth.uid() or public.is_admin())
     and public.is_active_teacher();
  if not found then raise exception 'Not allowed'; end if;
end $$;

revoke execute on function public.set_class_link(uuid, text, text, text) from anon, public;
grant  execute on function public.set_class_link(uuid, text, text, text) to authenticated;

-- ---------- Row Level Security ----------

alter table public.profiles       enable row level security;
alter table public.students       enable row level security;
alter table public.classes        enable row level security;
alter table public.fees           enable row level security;
alter table public.class_sessions enable row level security;

-- profiles: everyone reads own row; admins read/write all.
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- students: admins all; teachers read only students in their classes.
drop policy if exists students_admin_all on public.students;
create policy students_admin_all on public.students for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists students_teacher_read on public.students;
create policy students_teacher_read on public.students for select to authenticated
  using (public.is_active_teacher() and exists (
    select 1 from public.classes c where c.student_id = students.id and c.teacher_id = auth.uid()));

-- classes: admins all; teachers read their own (Zoom edits go through set_class_link).
drop policy if exists classes_admin_all on public.classes;
create policy classes_admin_all on public.classes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists classes_teacher_read on public.classes;
create policy classes_teacher_read on public.classes for select to authenticated
  using (teacher_id = auth.uid() and public.is_active_teacher());

-- fees: admins only. No teacher policy = teachers see nothing.
drop policy if exists fees_admin_all on public.fees;
create policy fees_admin_all on public.fees for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- class_sessions: admins all; teachers read/add for their own classes.
drop policy if exists sessions_admin_all on public.class_sessions;
create policy sessions_admin_all on public.class_sessions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists sessions_teacher_read on public.class_sessions;
create policy sessions_teacher_read on public.class_sessions for select to authenticated
  using (exists (select 1 from public.classes c where c.id = class_id and c.teacher_id = auth.uid()));
drop policy if exists sessions_teacher_insert on public.class_sessions;
create policy sessions_teacher_insert on public.class_sessions for insert to authenticated
  with check (public.is_active_teacher() and created_by = auth.uid() and exists (
    select 1 from public.classes c where c.id = class_id and c.teacher_id = auth.uid()));

-- =========================================================
-- FIRST ADMIN (run after creating your user in
-- Dashboard -> Authentication -> Users -> Add user):
--
--   update public.profiles set role = 'admin', full_name = 'Your Name'
--   where email = 'you@example.com';
-- =========================================================
