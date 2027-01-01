-- New sources through LurkAPI: YouTube comments, hiring signals (LinkedIn job listings) and
-- company news (Google News). Enum values are added on their own: a value can't be used in the
-- transaction that adds it, and nothing here uses them.
alter type public.platform add value if not exists 'youtube';
alter type public.platform add value if not exists 'jobs';
alter type public.platform add value if not exists 'news';
