-- 004: Online enrollments and Kelviq payments. Run after 003. Safe to run more than once.
--
-- enrollments    one row per checkout form on the website (customer, students, term).
--                The website may only INSERT a pending row; it can never read or change rows.
-- kelviq_orders  one row per payment received through Kelviq, written by the admin sync.
-- fees           gains due dates and links to enrollments / Kelviq orders.

drop table if exists public.kelviq_payments;
drop table if exists public.kelviq_subscriptions;

create table if not exists public.enrollments (
  id                    uuid primary key,
  parent_name           text not null check (char_length(parent_name) between 2 and 80),
  phone                 text not null check (char_length(phone) between 6 and 30),
  email                 text not null check (char_length(email) between 5 and 254 and email like '%_@_%'),
  students              jsonb not null check (jsonb_typeof(students) = 'array' and jsonb_array_length(students) between 1 and 8),
  payment_type          text not null check (payment_type in ('monthly','upfront')),
  months                int  not null check (months in (3,6,12)),
  monthly_amount        numeric(10,2) not null check (monthly_amount > 0 and monthly_amount < 10000),
  total_amount          numeric(10,2) not null check (total_amount > 0 and total_amount < 200000),
  currency              text not null default 'USD' check (currency = 'USD'),
  kelviq_session_id     text check (char_length(kelviq_session_id) <= 200),
  kelviq_customer_id    text not null check (kelviq_customer_id ~ '^en_[0-9a-f]{32}$'),
  status                text not null default 'pending' check (status in ('pending','active','completed','cancelled')),
  subscription_id       text,
  first_paid_at         timestamptz,
  cancel_scheduled_for  date,
  processed_at          timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists enrollments_status on public.enrollments (status, created_at desc);

create table if not exists public.kelviq_orders (
  order_id            text primary key,
  enrollment_id       uuid references public.enrollments(id) on delete set null,
  customer_name       text,
  customer_email      text,
  customer_ref        text,
  billing_type        text,
  plan_identifier     text,
  amount              numeric(10,2) not null,     -- before tax (what the academy charged)
  total               numeric(10,2),              -- incl. tax
  currency            text not null,
  paid_at             timestamptz not null,
  subscription_id     text,
  is_renewal          boolean not null default false,
  assigned_student_id uuid references public.students(id) on delete set null,
  created_at          timestamptz not null default now()
);
create index if not exists kelviq_orders_paid on public.kelviq_orders (paid_at desc);

alter table public.students add column if not exists plan text;
alter table public.students add column if not exists enrollment_id uuid references public.enrollments(id) on delete set null;
alter table public.students add column if not exists source text not null default 'admin';
create index if not exists students_email_lower on public.students (lower(email));

alter table public.fees add column if not exists due_on date;
alter table public.fees add column if not exists enrollment_id uuid references public.enrollments(id) on delete set null;
alter table public.fees add column if not exists kelviq_order_id text references public.kelviq_orders(order_id) on delete set null;
update public.fees set due_on = month where due_on is null;
create index if not exists fees_due on public.fees (status, due_on);
create index if not exists fees_student on public.fees (student_id, month);
create index if not exists fees_enrollment on public.fees (enrollment_id);

alter table public.enrollments   enable row level security;
alter table public.kelviq_orders enable row level security;

drop policy if exists enroll_public_insert on public.enrollments;
create policy enroll_public_insert on public.enrollments for insert to anon
  with check (status = 'pending' and processed_at is null and subscription_id is null
              and first_paid_at is null and cancel_scheduled_for is null);
drop policy if exists enroll_admin_all on public.enrollments;
create policy enroll_admin_all on public.enrollments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists kq_orders_admin_all on public.kelviq_orders;
create policy kq_orders_admin_all on public.kelviq_orders for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.enrollments, public.kelviq_orders from anon, public, authenticated;
grant insert (id, parent_name, phone, email, students, payment_type, months, monthly_amount, total_amount,
              currency, kelviq_session_id, kelviq_customer_id) on public.enrollments to anon;
grant select, insert, update, delete on public.enrollments, public.kelviq_orders to authenticated;
