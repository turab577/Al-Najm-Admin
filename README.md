# Al-Najm Academy Admin

Staff panel (Next.js 16 + Supabase) for admins and teachers.

| Role | Can access |
|---|---|
| **Admin** | Dashboard, all teachers and admins (create, change role, deactivate), all students, all classes (assign teacher, Zoom link, schedule, status), all fees, all attendance |
| **Teacher** | Only their own classes: student name, schedule, Zoom link (can edit), attendance log. No fees, no other teachers, no admin pages |

Access is enforced twice: the `/admin` and `/teacher` layouts check the role, and Postgres Row Level Security limits what each user's queries return.

## Setup
1. Create a Supabase project. In **SQL Editor** run `supabase/schema.sql`, then `supabase/002_hardening.sql`.
2. In **Authentication → Sign In / Providers**, turn off "Allow new users to sign up" (staff are created by admins only).
3. In **Authentication → Users → Add user**, create your own account, then run:
   `update public.profiles set role = 'admin', full_name = 'Your Name' where email = 'you@example.com';`
4. `cp .env.local.example .env.local` and fill in the URL, anon key and service role key (**Project Settings → API**).
5. `npm install && npm run dev` and open http://localhost:3001

After that, add teachers and other admins from **Teachers & Admins**.
