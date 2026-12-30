alter table public.content_items add column if not exists answer text;

comment on column public.content_items.answer is 'Flashcard answer. Null for other sources.';
