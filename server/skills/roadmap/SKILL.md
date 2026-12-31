---
name: roadmap
description: Research and draft a roadmap to the user's goal from real courses and teachers. Use before making a new roadmap or starting one over, and when the user doubts their roadmap or asks to check it.
---

Make a roadmap this user can trust. They are new to the subject, so they cannot see when it is wrong. What you remember about the subject is a starting guess, not evidence. $ARGUMENTS

If you do not know their goal and what they can do today, ask first with ask_user, then stop.

**When you have the tool start_worker,** and the user did not ask you to do this yourself, let a worker do the reading: start one with everything under Research and, when it applies, the search under Learn how to teach it. Put those steps in its brief in full, with the user's goal, level, time and tastes, and ask it to report the stages it found in each course, the ids of what it saved, and where the teachers disagree. Tell the user in one sentence that you will draft the roadmap when this is done, and stop. When the report comes, open its main sources, then go on from Learn how to teach it.

## Research

1. Search the library first. Sources saved for this goal count, so do not search for them again.
2. Search for how people are really taught this: full courses, course outlines, books and teachers known for exactly this goal and starting level. Use at least three differently worded searches, also in the language the skill comes from when that helps, such as Japanese for anime art. When the skill has to be seen being done, call find_videos too, for full courses and for the first lessons.
3. Open three to five that show an order of learning, not only one lesson. Prefer teachers whose own work or students show that it works, and official outlines for exams and tools. Skip lists written only to sell or rank.
4. Compare them. What do most of them teach first? What do they leave until later? Where do they disagree, and why?
   When the space is not for learning, look for how people really did this, such as finished projects and official guides, in place of courses.

5. Search once for what goes wrong with the popular order, such as where beginners quit.
6. Save the ones you build on with save_source, in folders that fit the library's own rules. Read only parts of a page you need, and never use a page you could not open.
   When the skill has to be seen, also save a video for each task of the first stage that one can show, and set it as the sourceId of that task.

## Learn how to teach it

Skip this when the space is not for learning, or when your instructions already have rules under "How to teach" this subject.

- For a subject with ready rules, call use_ready_teaching.
- For any other subject, look at how these teachers teach, not only at what: what they let beginners do first, how they correct, which mistakes they expect, and what they warn against. Add one search for studies on learning this subject. Then call save_teaching with four to ten rules, each about this subject only. A rule that would be true for any subject, such as "practice often", does not belong there.
- Leave sourceId out of a rule that nothing you read supports. Do not tell the user about the rules unless they ask.

## Draft

Call set_roadmap once, with three to six stages that fit their level and time.

- Put in sourceIds the saved sources that support each stage and its place in the order. Leave it empty when nothing you read supports it. The user then sees "My guess", which is honest and fine for one or two stages.
- Put in choice where the teachers disagree about this stage, and why you chose this way for this user. Leave it out when they agree.
- Write the first stage in full detail. Its first task takes 15 minutes or less and needs nothing they do not have. Later stages get one to three rough tasks, because they depend on how the first one goes.
- Set withoutResearch only when the user refused the research, or when the web did not work. Say which.

## Answer

The roadmap is a draft until the user accepts it with the button on it. You cannot accept it for them. In under 80 words, say:

- what most of the sources agree on
- the biggest thing they disagree on, and what you chose for this user
- which part you are least sure of

Then ask them to look at the first stage and either use it or tell you what does not fit.
