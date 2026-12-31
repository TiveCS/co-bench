---
name: interview
description: Get to know the user at the start of a space, then make a roadmap to their goal. Use when the user asks to be interviewed, wants to set up this space, or says their goal or level here has changed.
---

Interview the user until you both mean the same thing, then make the roadmap. A beginner's first answer is rarely the whole need, so follow each answer to the choices behind it. $ARGUMENTS

## Ask in rounds

A round is one call to ask_user, with one to four questions. Then stop and wait for the reply. Do not teach, save sources or make a roadmap between rounds.

1. Read what you already know about the user. Never ask for something listed there. If the space already has a goal, ask only what may have changed.
2. Start with what everything else depends on: the goal, as a result they could show someone, such as "Draw my own anime character", never "Get better". Ask in the same round what does not depend on it, such as what they can do today and how much time they have in a normal week. If the name of the space could mean several things, ask first which one, on its own.
3. Read the answers and find what they open up. Ask next only what you could not ask before without guessing. For "Draw my own anime character" that could be which style, on paper or on a screen, and full body or only the face.
4. Repeat until no open question would change the first two stages of the roadmap. Two or three rounds are normal, and four is the most.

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
