-- =========================================================
-- Security hardening. Run AFTER schema.sql (safe to re-run).
-- =========================================================

-- 1) Helper: does the current user teach this class (and is active)?
create or replace function public.teaches(p_class uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_teacher()
     and exists (select 1 from public.classes where id = p_class and teacher_id = auth.uid());
$$;

-- 2) Teachers read their classes only through this function, which returns
--    only the fields they need (no student email/phone, no fees).
create or replace function public.my_classes()
returns table (
  id uuid, title text, course text, days text[], start_time time, duration_min int, timezone text,
  zoom_link text, zoom_meeting_id text, zoom_passcode text, status text,
  student_name text, guardian_name text, student_timezone text, sessions jsonb
) language sql stable security definer set search_path = public as $$
  select c.id, c.title, c.course, c.days, c.start_time, c.duration_min, c.timezone,
         c.zoom_link, c.zoom_meeting_id, c.zoom_passcode, c.status,
         s.full_name, s.guardian_name, s.timezone,
         coalesce((select jsonb_agg(to_jsonb(x)) from (
           select cs.session_date, cs.status, cs.notes from public.class_sessions cs
           where cs.class_id = c.id order by cs.session_date desc, cs.created_at desc limit 5) x), '[]'::jsonb)
    from public.classes c join public.students s on s.id = c.student_id
   where c.teacher_id = auth.uid() and c.status <> 'ended' and public.is_active_teacher()
   order by c.start_time nulls last;
$$;

-- 3) Remove direct teacher access to tables. Teachers now use my_classes(),
--    set_class_link() and an INSERT-only policy on class_sessions.
drop policy if exists students_teacher_read on public.students;
drop policy if exists classes_teacher_read  on public.classes;
drop policy if exists sessions_teacher_read on public.class_sessions;
drop policy if exists sessions_teacher_insert on public.class_sessions;
create policy sessions_teacher_insert on public.class_sessions for insert to authenticated
  with check (
    public.teaches(class_id)
    and created_by = auth.uid()
    and session_date between current_date - 7 and current_date + 1
  );

-- 4) Data validation in the database (cannot be bypassed by the API).
do $$ begin
  alter table public.classes add constraint classes_zoom_https
    check (zoom_link is null or zoom_link ~* '^https://([a-z0-9-]+\.)*zoom\.(us|com)(/|$)');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.classes add constraint classes_lengths check (
    length(title) <= 120 and coalesce(length(course),0) <= 120 and coalesce(length(zoom_link),0) <= 500
    and coalesce(length(zoom_meeting_id),0) <= 30 and coalesce(length(zoom_passcode),0) <= 30
    and duration_min between 10 and 180
    and days <@ array['Mon','Tue','Wed','Thu','Fri','Sat','Sun']);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.students add constraint students_lengths check (
    length(full_name) between 1 and 120 and coalesce(length(email),0) <= 254 and coalesce(length(phone),0) <= 30
    and coalesce(length(guardian_name),0) <= 120 and coalesce(length(notes),0) <= 1000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.class_sessions add constraint sessions_notes_len check (coalesce(length(notes),0) <= 500);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.fees add constraint fees_currency check (currency in ('USD','GBP','EUR','CAD','AUD','PKR'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.profiles add constraint profiles_lengths check (length(full_name) <= 120 and coalesce(length(phone),0) <= 30);
exception when duplicate_object then null; end $$;

-- 5) Privileges: anonymous users get nothing; logged-in users cannot TRUNCATE
--    (TRUNCATE ignores RLS) or alter tables; functions are callable only where needed.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.is_admin()          to authenticated;
grant execute on function public.is_active_teacher() to authenticated;
grant execute on function public.teaches(uuid)       to authenticated;
grant execute on function public.my_classes()        to authenticated;
grant execute on function public.set_class_link(uuid, text, text, text) to authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;
