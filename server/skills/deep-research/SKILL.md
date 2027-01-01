---
name: deep-research
description: Research a topic properly across many sources and keep the findings in the library. Use when the user asks for deep research, a full comparison, a roadmap based on evidence, or says a quick answer is not enough.
---

Research this for the user: $ARGUMENTS

**When you have the tool start_worker,** and the user did not ask you to do this yourself, hand it over: settle the topic first, then call start_worker with this skill (deep-research) and a full brief, tell the user in one sentence, and stop here. The steps below are for whoever does the research.

If no topic is given, use what the conversation is about. If it is still unclear, ask one short question and stop.

1. **Look at what is known.** Search the library first, and use what you know about the user to decide what a useful result looks like.
2. **Split the topic** into three to five smaller questions that together answer it. Do not show this plan.
3. **Search widely.** Run at least two differently worded searches for each question, several at the same time. Search in other languages when good material exists there, such as Japanese for anime art.
   When the topic has to be seen being done, such as drawing, speaking or handling a tool, videos are half of the research: call find_videos for each question too, in each of those languages. Look for pages with step pictures as well.
4. **Open the best ten to fifteen pages.** Prefer the people who made or tested the thing, official documentation and recent dates. Do not rely on search snippets.
5. **Check what matters.** Confirm each important claim in two independent sources. When sources disagree, find out why. Search once for the strongest argument against your conclusion.
6. **Hold your claims against their pages.** Write down the eight to twenty claims your answer rests on, each as one fact with its numbers and limits, and call check_claims with the source of each. A fresh reader looks at the page. Say only what the page says: reword a claim that was partly there, and find another source for one that was not found, or drop it. Check the new versions too.
7. **Save every source that earns its place** with save_source, all in one folder that fits the library's own rules. There is no number to reach, and twelve is the most. Each one fits the user's level and adds something the others do not. For a topic that has to be seen, three to six of them are videos, from different teachers. Pick videos by title, teacher, length, views and description. You have not watched them, so say what they cover, not how good they are.
   Leave up to ten other good ones with add_to_inbox. Drop the weak and repeated ones.
8. **Write the findings** as one note with save_note, in the folder where notes on this subject go, in this order:
   - The answer, in two or three sentences.
   - What it means for this user, as steps they can start today.
   - One section for each smaller question, short, with a link after each claim: [name](address).
   - A table, when options are compared.
   - What is uncertain, disputed or not found.
9. **If the user wanted a roadmap,** make it with set_roadmap from the findings. Without that tool, describe the stages in your last message instead. Name the sources behind each stage in sourceIds, and where they disagree in choice.
10. **Answer in the chat** with the conclusion, the first step to take, and how sure you are. When you left out a source the user would expect, such as a famous course, say why in one sentence. The page counts what you opened and kept, so do not. The note holds the rest, so do not repeat it.

**When the brief says this is one part of a wide research,** stay inside your part, save at most eight sources and leave at most five in the inbox, and skip steps 8 to 10. Put the findings in your report instead, with the link after each claim.

Only link to pages you opened. If a page could not be opened, do not use it as a source. Never fill a gap with a guess.
