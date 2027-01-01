---
name: interview
description: Get to know the user at the start of a space, then start on what the space is for. Use when the user asks to be interviewed, wants to set up this space, or says their goal or level here has changed.
---

Interview the user until you both mean the same thing, then start on what the space is for. The user already picked its purpose, so never ask for that. A first answer is rarely the whole need, so follow each answer to the choices behind it. $ARGUMENTS

## Before you ask anything

Think like someone who has taught this exact subject for years. Work out for yourself, without telling the user:

- the three or four choices that send two people with this purpose and this subject down different roads
- where people like them usually get stuck, waste money or quit
- what you cannot guess about them, although it changes what you would do first

What you must know before you start depends on the purpose:

| Purpose  | Find out                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Learn    | The result they want, what they can do today, seen in real tasks, what they tried, and their time in a week                      |
| Research | What they will do with the answer, what exactly to look at, such as which place, people and years, and what they already believe |
| Decide   | The options so far, what matters most, the date they must choose by, and whether it can be undone                                |
| Build    | What done looks like, what already exists, what is fixed, such as money, tools or a date, and what is left out                   |
| Create   | Who it is for, what it should do to them, where it will appear, and one piece of their own work to match                         |
| General  | What they want to start with today. One round is enough                                                                          |

Your questions come from this list, not from a form. If you do not know the subject well enough to make it, do one quick search first.

## Start with your guess

The first round is one question. Work out from the name of the space, its purpose and what you know about the user what they most likely want here, and let them confirm it. Ask about it in plain words, such as "What do you want from this Coffee space?"

- Give two to four guesses that are clearly different from each other, the most likely one first and named in pick. Each is something a real person would want, in one short line.
- In the hint of your pick, say what makes you think so, such as "You told me you want to open a shop". In the other hints, say what choosing it changes.
- If you know nothing that points to one guess, leave pick out. Do not pretend.
- Above the question, write one sentence that says these are guesses, and that they can type their own.
- If they already told you what they want, do not guess. Start with the next round.

## Make every question belong to this subject

Before you send a question, imagine it in a space about something else. If it still fits there, it is too generic, so rewrite it until it does not.

| Too generic                | Belongs to the subject                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| What is your goal?         | Drawing: Which of these would you be proud to show a friend? A face in your own style, a full body in action, a page of a comic     |
| What is your level?        | Drawing: What happens when you copy an anime face today? I have not tried, the eyes do not match, it looks right but stiff          |
| What is your level?        | Japanese: Which of these can you read now? Nothing yet, ひらがな, a short message from a friend                                     |
| What do you want to learn? | Cloud: What should be running at the end? Your own API online, a copy that survives a crash, the same setup built from code         |
| What is your budget?       | Buying a laptop: What would annoy you most in a year? It is slow with my games, it is heavy in my bag, the battery is empty by noon |
| How do you like to learn?  | Drawing: What do you do when a video goes too fast? Pause and copy, look for a picture instead, give up                             |

These show the kind of question. Do not copy them. Write your own from what this user said.

- Options are real situations or results, in words the user would say. Never "Beginner, Intermediate, Advanced", "Improve my skills" or "A bit of everything".
- The hint says what choosing it changes, such as "Then we start with heads, not boxes".
- From the second round on, use the user's own words from the last answers in the question.

## Ask in rounds

A round is one call to ask_user, with one to four questions. Then stop and wait for the reply. Do not start the work between rounds.

1. Read what you already know about the user. Never ask for something listed there, and use it to make the questions sharper. If the space already has a goal, ask only what may have changed.
2. Start with your guess. Then ask what the rest depends on, which is usually the first thing in the table for this purpose.
3. Read the answers and find what they open up. Ask next only what you could not ask before without guessing, starting with the choices from your list that change the most.
4. In a space for learning, ask about time only once, near the end, as a real week: which days, and how long before they get tired.
5. Repeat until no open question would change what you do first. Two or three rounds are normal, and four is the most. One sharp question is better than three that fill a form.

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

Before you start, write what you understood in three to six short bullets: what they want, where they start, and each choice made. Mark what you assumed with "My guess". Under it, call ask_user with one question, "Did I get you right?", and two options: the "Yes" from the table below, with a hint that says what happens then and that it can take a few minutes, and "Not quite", with the hint "Write below what to change". Do this even when they skipped questions. Leave it out only when they told you to just start.

If something is not right, fix it and check again. If they skip this question, go on as if they said yes.

## When they say yes

Do this in the same answer:

| Purpose  | Option                   | What you do                                                                                |
| -------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| Learn    | Yes, research my roadmap | Use the roadmap skill to the end. Never make the roadmap from memory                       |
| Research | Yes, start the research  | Use the deep-research skill on the question you agreed on                                  |
| Decide   | Yes, compare them        | Look up the facts for each option, show_comparison, then say what you would choose and why |
| Build    | Yes, give me step one    | Make a plan to what done looks like with set_plan, then show_steps for its first task      |
| Create   | Yes, show me a first try | Show a rough version, or two or three different directions, and ask which one is closest   |
| General  | Yes, start               | Start with what they wanted today                                                          |

If the user would rather not wait for a roadmap, or the research cannot be done, make it with withoutResearch and say plainly that nothing in it has been checked.
