---
name: wide-research
description: Research a big topic with several workers at once, about fifty pages, put together as one report. Use when the user asks for wide research or a full survey, or when a topic has several large parts that each need research of their own. For one clear question, deep-research is enough.
---

Research this widely for the user: $ARGUMENTS

If no topic is given, use what the conversation is about. If it is still unclear, or the answer would change what to look for, ask one short question and stop.

**Without the tool start_worker,** do it yourself by the skill deep-research, and say that it covers less because workers are off.

1. **Look at what is known.** Search the library first, and decide what a useful result looks like for this user.
2. **Split the topic** into three to five parts. Together they answer the whole question, and no two look for the same thing. Good splits are by part of the subject, by place, by point of view, or by kind of evidence. Make one of them look for what speaks against the answer the user hopes for.
3. **Start one worker for each part,** all in one message, with the skill deep-research and the same team for all. In each brief say:
   - the whole question, and what the user wants it for
   - what this part covers, and in one line what the other parts cover, so that it stays out of them
   - where to look first, and in which languages
   - everything about the user that matters: goal, level, language, tools, and what they already have or ruled out
   - the folder for the sources, the same for all
   - that it is one part of a wide research, so it writes no note
4. **Tell the user** in two sentences which parts are being looked into, and go on with the conversation.
5. **When the reports come,** you get them together. Put them together as one result, as that message says. The note starts with the answer and what it means for this user, then one section for each thing they need to know, which is not always one for each part, then what is uncertain or disputed.
