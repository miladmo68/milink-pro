-- Clients may run several projects at the same time (owner decision, 2026-12-12).
-- Removes the rule from one_open_project_v1.sql that blocked a new project while
-- another was still a draft, submitted or in review. Run once in the Supabase SQL editor.
drop trigger if exists project_briefs_one_open on public.project_briefs;
drop function if exists public.enforce_one_open_project();
