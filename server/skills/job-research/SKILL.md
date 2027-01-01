---
name: job-research
description: Find open jobs that fit the user, keep them on the Jobs page, and show what the user lacks for them. Use when the user looks for work, asks about vacancies, salaries or the job market, or wants job research that repeats.
---

Find jobs for this user: $ARGUMENTS

## Before the search

Skip this part when you are a worker, or when this runs on a schedule.

1. Look at what is known about the user. For a search that is worth something you need: the work they do now and for how long, the main technologies, other roles they are open to, where they want to work, whether they need a visa, which languages they speak and how well, remote or office, and the lowest pay they accept.
2. Ask for the missing ones with ask_user, at most four at once, the ones that rule out the most jobs first. They may also attach a CV. Remember the answers for this space.
3. When they want it to repeat, call set_schedule with this skill (job-research) and background set to true. When they did not say how often, suggest once a week. Write everything from step 1 into the brief. Then offer to run it now, or call run_schedule when they want results today.
4. When they want it once, hand it to a worker with start_worker and this skill, with the same brief. Without that tool, do the search yourself.

## The search

1. **Call list_jobs first.** It shows what is known, what the user did not want and why, and the names of gaps in use. Do not look for a known job again. Leave out what the user turned down for a reason that also counts for a new one, such as pay or place.
2. **Search widely.** Several differently worded searches in one message: each role they are open to, each place, and the language of that country too. Look at job boards for that country and that kind of work, and at career pages of companies that hire people like them.
3. **Open every vacancy you want to save.** A search result is not enough, because it may be closed. When a job board links to the company's own page, open that and save its address. Never use LinkedIn. When a site does not let you in, skip it.
4. **Save with save_jobs,** up to 25 for one run, several in one call. Save what fits and what is worth a try. Also save up to five that miss by one or two things, because they show what to learn.
   - fit: "strong" when they meet everything the ad requires. "try" when one or two requirements are missing or replaceable, such as another language with the same ideas. "no" when they would be turned down.
   - why: the deciding fact of this ad for this user. Never "great match", and never a score.
   - gaps: only what the ad asks for and the user does not have, as far as you know. What you do not know about the user is not a gap: put it in the report as a question. Keep what is required apart from what is a plus. One short name for each, the same name every time. The name alone helps nobody, so put in asks exactly how much this ad wants, with the number or level it gives, such as "5+ years of backend", and in has what the user has of it, such as "about 3 years". Set learn to false for what no study gives, such as years of work.
   - experience: what the ad says about years and level, with its numbers, also when the user has enough.
   - pay: exactly what the ad says. Never estimate it, and never take it from another site.
5. **Update the known ones** you came across: call mark_jobs with closed when an ad says that it is filled. When list_jobs marks some with "numbers missing", open up to ten of those again and save them with what the ad asks exactly.

## The report

- How many new ones, and the one to three best with the deciding reason.
- What stands in the way most often.
- Pay, only when several ads name it. The Jobs page works out the average itself.
- What you could not open, and what you would need to know about the user to judge better.

Be honest. When nothing good is there, say so. When they aim too high or too low, say that with the ads that show it. Never write that they fit when a requirement is missing.
