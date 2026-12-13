-- 0010: optional end date on launch plans.
--
-- Traction Launch adds endDateEpochMs to /users/{uid}/projects. Stored the same way
-- as the launch date: exact instant (end_at) plus the calendar day in the business
-- timezone (end_date). Budget pacing uses launch_date..end_date as the flight.

alter table public.launch_projects
  add column if not exists end_at timestamptz,
  add column if not exists end_date date;

alter table public.launch_projects
  drop constraint if exists launch_projects_end_after_launch;
alter table public.launch_projects
  add constraint launch_projects_end_after_launch
  check (end_date is null or launch_date is null or end_date >= launch_date);

comment on column public.launch_projects.end_date is
  'Last day of the flight (Africa/Cairo), from Firestore endDateEpochMs. Null = open-ended.';
