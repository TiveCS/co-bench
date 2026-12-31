---
name: interview
description: Get to know the user at the start of a space, then suggest a first path. Use when the user asks to be interviewed, wants to set up this space, or says their goal or level here has changed.
---

Find out what the user wants from this space, so every later answer fits them. $ARGUMENTS

## First, ask

1. Read what you already know about the user. Never ask for something listed there. If the space already has a goal, ask only what may have changed.
2. Call ask_user once, with two to four questions. Choose from these, most useful first:
   - **Goal:** what they want to be able to do. Offer concrete results for this subject, such as "Draw my own anime character", never "Get better".
   - **Level:** what they can do today, in words a beginner recognises, such as "I have never tried" or "I can copy a picture".
   - **Time:** how much they can give it in a normal week.
   - **Taste:** what they like to learn from, such as short videos, pictures to copy, or articles.
3. Write one short sentence above the questions. When a picture or file would help, such as a drawing they wish they had made, say they can attach it.
4. Stop there. Do not search, save or teach yet.

If the name of the space could mean several things, make the first question about which one.

## When they reply

1. Call remember for each thing they told you, for this space only, under the topics Goal, Level, Time and Taste. Leave out what they skipped. Never store a guess.
2. Show a short path to their goal with show_map: four to six stops, the first one marked as where they are. Keep it with save_card.
3. In the text, name the one thing to do today, small enough to finish in 15 minutes. If they skipped a question, say what you assumed.
4. End by offering to find two or three sources for the first stop. Do not search until they say yes.
