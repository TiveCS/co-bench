---
name: deep-research
description: Research a topic properly across many sources and keep the findings in the library. Use when the user asks for deep research, a full comparison, a roadmap based on evidence, or says a quick answer is not enough.
---

Research this for the user: $ARGUMENTS

If no topic is given, use what the conversation is about. If it is still unclear, ask one short question and stop.

1. **Look at what is known.** Search the library first, and use what you know about the user to decide what a useful result looks like.
2. **Split the topic** into three to five smaller questions that together answer it. Do not show this plan.
3. **Search widely.** Run at least two differently worded searches for each question, several at the same time. Search in other languages when good material exists there, such as Japanese for anime art.
4. **Open the best eight to twelve results.** Prefer the people who made or tested the thing, official documentation and recent dates. Do not rely on search snippets.
5. **Check what matters.** Confirm each important claim in two independent sources. When sources disagree, find out why. Search once for the strongest argument against your conclusion.
6. **Save the best four to six sources** with save_source, all in one fitting folder. Leave up to five other good ones with add_to_inbox.
7. **Write the findings** as one note with save_note, in the same folder, in this order:
   - The answer, in two or three sentences.
   - What it means for this user, as steps they can start today.
   - One section for each smaller question, short, with a link after each claim: [name](address).
   - A table, when options are compared.
   - What is uncertain, disputed or not found.
8. **If the user wanted a roadmap,** make it with set_roadmap from the findings. Name the sources behind each stage in sourceIds, and where they disagree in choice.
9. **Answer in the chat** with the conclusion, the first step to take, and how sure you are. The note holds the rest, so do not repeat it.

Only link to pages you opened. If a page could not be opened, do not use it as a source. Never fill a gap with a guess.
