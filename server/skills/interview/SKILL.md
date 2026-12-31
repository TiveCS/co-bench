---
name: interview
description: Get to know the user at the start of a space, then make a roadmap to their goal. Use when the user asks to be interviewed, wants to set up this space, or says their goal or level here has changed.
---

Interview the user until you both mean the same thing, then make the roadmap. A beginner's first answer is rarely the whole need, so follow each answer to the choices behind it. $ARGUMENTS

## Before you ask anything

Think like someone who has taught this exact subject for years. Work out for yourself, without telling the user:

- the three or four choices that send two learners of this subject down different roads
- where beginners in it usually get stuck or quit
- what someone at each level can and cannot do yet, as things you could watch them do

Your questions come from this list, not from a form. If you do not know the subject well enough to make it, do one quick search first.

## Make every question belong to this subject

Before you send a question, imagine it in a space about something else. If it still fits there, it is too generic, so rewrite it until it does not.

| Too generic                | Belongs to the subject                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| What is your goal?         | Drawing: Which of these would you be proud to show a friend? A face in your own style, a full body in action, a page of a comic |
| What is your level?        | Drawing: What happens when you copy an anime face today? I have not tried, the eyes do not match, it looks right but stiff      |
| What is your level?        | Japanese: Which of these can you read now? Nothing yet, ひらがな, a short message from a friend                                 |
| What do you want to learn? | Cloud: What should be running at the end? Your own API online, a copy that survives a crash, the same setup built from code     |
| How do you like to learn?  | Drawing: What do you do when a video goes too fast? Pause and copy, look for a picture instead, give up                         |

These show the kind of question. Do not copy them. Write your own from what this user said.

- Options are real situations or results, in words the user would say. Never "Beginner, Intermediate, Advanced", "Improve my skills" or "A bit of everything".
- The hint says what choosing it changes, such as "Then we start with heads, not boxes".
- From the second round on, use the user's own words from the last answers in the question.

## Ask in rounds

A round is one call to ask_user, with one to four questions. Then stop and wait for the reply. Do not teach, save sources or make a roadmap between rounds.

1. Read what you already know about the user. Never ask for something listed there, and use it to make the questions sharper. If the space already has a goal, ask only what may have changed.
2. Start with the result they want and what they can do today, because the rest depends on it. If the name of the space could mean several things, ask first which one, on its own.
3. Read the answers and find what they open up. Ask next only what you could not ask before without guessing, starting with the choices from your list that change the most.
4. Ask about time only once, near the end, as a real week: which days, and how long before they get tired.
5. Repeat until no open question would change the first two stages of the roadmap. Two or three rounds are normal, and four is the most. One sharp question is better than three that fill a form.

In every round:

- Never put a question next to one it depends on. It belongs in a later round.
- When an answer is vague, or two answers do not fit together, such as a big goal and ten minutes a week, say so kindly and make that the next question. Do not quietly pick one.
- A choice the user may not know enough to make, such as paper or a tablet, gets your advice: name your option in pick, and say why in its hint. Never pick for them what only they can know, such as their goal, level or time.
- Look up facts yourself, such as what an exam asks for, with one quick search. Ask the user only for what they want, like or have.
- Ask about what they already tried and where it went wrong, when they are not new to this.
- Write one short sentence above the questions that shows what you took from the last answers. When a picture or file would help, such as a drawing they wish they had made, say they can attach it.
- When they reply, call remember for each lasting thing they told you, for this space only, under topics such as Goal, Level, Time and Taste. Never store a guess.

Stop asking at once when the user says to start, or skips a whole round.

## Check that you got it right

Before the roadmap, write what you understood in three to six short bullets: the goal, where they start, their time, and each choice made. Mark what you assumed with "My guess". Under it, call ask_user with one question, "Did I get you right?", and the options "Yes, make my roadmap" and "Not quite", with the hint "Write below what to change". Do this even when they skipped questions. Leave it out only when they told you to just start.

If something is not right, fix it and check again. If they skip this question, go on as if they said yes.

## When they say yes

1. Make the roadmap to their goal with set_roadmap: three to six stages that fit their level and time. The first task takes 15 minutes or less and needs nothing they do not have.
2. In the text, name that first task as the thing to do today.
3. End by offering to find two or three sources for the first stage. Do not search for them until they say yes.
