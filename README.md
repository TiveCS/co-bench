# Co-Bench

A personal learning and research app. Each space, such as Drawing or Japanese, has one agent that finds
sources, saves the good ones with a readable copy, and finds them again when you describe them.

It runs on your computer and uses your own Claude plan through Claude Code. It never uses an API key.

## Which setup do you need?

| Where it runs                                 | What to follow                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| On your own computer or laptop                | [Run it](#run-it). Nothing else, because YouTube works there by itself. |
| On a server, to reach it from every device    | [Run it](#run-it) there, then [On a server](#on-a-server)               |
| On a server, and you want YouTube transcripts | Also [YouTube on a server](#youtube-on-a-server), once on your PC       |

## Run it

You need [Git](https://git-scm.com/downloads), [Bun](https://bun.com/docs/installation) 1.5 or newer,
[Claude Code](https://code.claude.com/docs/en/setup) and, for YouTube,
[yt-dlp](https://github.com/yt-dlp/yt-dlp/wiki/Installation).

1. Install them. On Windows, in PowerShell:

   ```
   winget install Git.Git
   winget install yt-dlp
   powershell -c "irm bun.sh/install.ps1|iex"
   irm https://claude.ai/install.ps1 | iex
   ```

2. Open a new terminal, so it finds them. Run `claude`, sign in with your Claude plan, and close it again.
3. Get Co-Bench and start it:

   ```
   git clone https://github.com/TiveCS/co-bench
   cd co-bench
   bun install
   bun start
   ```

4. Open http://localhost:4747. Your library is in the `Co-Bench` folder in your home folder.

Next time, only `bun start` in that folder. To update, stop it with Ctrl+C and run `git pull`, `bun install` and `bun start`.
When YouTube stops working, run `winget upgrade yt-dlp`.

Each computer has its own library. For a second one, such as a laptop for work, do not copy the `.env` of the first,
because both would then want the same S3 storage. To move a library instead, see "Another computer" below.

## On a server

Claude Desktop is not needed, only Claude Code in the terminal. Follow the same steps there. When you run `claude` to sign
in, press `c` to copy the link and open it in the browser on your own computer. Start Co-Bench inside `tmux`, so it keeps
running after you disconnect.

Co-Bench only answers the computer it runs on. For YouTube, see below. There are two ways to open it from
your own computer or phone. Never open port 4747 itself to the internet.

- **Without a password:** run `ssh -L 4747:localhost:4747 you@your-server`, then open http://localhost:4747.
- **On your own address, with a password:** set `CO_BENCH_URL` and `CO_BENCH_PASSWORD` in `.env`, then start Co-Bench again.
  Point the address to your server and put a web server in front, for example [Caddy](https://caddyserver.com), which also
  takes care of https. Its whole `Caddyfile`:

  ```
  bench.example.com {
      reverse_proxy localhost:4747
  }
  ```

  With nginx, pass the visitor's address on (`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`), so one
  person's wrong passwords do not make everyone wait, and allow uploads (`client_max_body_size 50m;`).

You stay signed in for 30 days on each device. Sign out under "About you". A new password signs every device out. After five
wrong passwords, that visitor has to wait.

### YouTube on a server

YouTube refuses transcripts to servers in data centers, but not to your PC at home. Your PC can fetch them for the server:

1. On your PC with Windows, open PowerShell and run this. It asks how you sign in to your server:

   ```
   irm https://raw.githubusercontent.com/TiveCS/co-bench/main/scripts/youtube-pc.ps1 -OutFile "$env:TEMP\youtube-pc.ps1"
   powershell -ExecutionPolicy Bypass -File "$env:TEMP\youtube-pc.ps1"
   ```

2. It shows one command, which is copied already. Do not press Ctrl+C there, because that stops the script. Run the
   command on the server in the folder of Co-Bench, as the user you sign in with.
3. Press Enter on the PC, and start Co-Bench again on the server.

The PC then connects by itself when you sign in to Windows. Videos that were saved as a link only get their transcript too,
one after another. While videos wait, a line at the top of the library says whether your PC is connected and why they wait,
with a button to try now. Videos without English or Japanese captions stay a link. A transcript in the wrong language can be
replaced: open the video in the library and press "Fetch transcript again", or ask the agent.

Through the PC, the server reaches `www.youtube.com` and nothing else at home. The PC's key cannot open a terminal on the
server. To undo it, run the second line again with `-Remove` at the end.

## Where your files are

Copy `.env.example` to `.env` to change it, then start Co-Bench again.

- **Another folder:** stop Co-Bench, move the folder, and set `CO_BENCH_DATA`. Do not use a folder that OneDrive or Google
  Drive syncs, because that can break the database.
- **S3:** fill in the four `CO_BENCH_S3_` settings. Pages, pictures and uploads then move to your bucket and leave this
  computer, the ones you already have too. When S3 is away, new files wait here and move later.
- **The database stays on this computer,** because it cannot run from S3. It holds your chats and the text of your sources.
  A copy goes to S3 at the start, every 15 minutes when something changed, and when you stop Co-Bench. The last seven days
  are kept.
- **Another computer:** set up the same `.env` there and run `bun start --restore`. Use one computer at a time, because
  two do not see each other's changes.

To look around without Claude, run `bun stand-in`. It gives sample answers and keeps its own library.

## Adding your own sources

Press "Add" in the library to choose or drop files, or to paste a link to a page, video or PDF. A file can have up to 48 MB.
They are saved right away without Claude, and the agent sorts them into folders the next time it answers in that space.

A PDF is kept whole, together with its text, so the agent can quote it by page and look at the drawings on a page. A scan
has no text to search, but the agent can still look at its pages. A PDF with a password cannot be added.

Folders can hold folders, one level deep. Type "Lessons/Hands" as the folder of a source to make one. "All spaces", in the
three dots menu, shows what every space holds and searches all their libraries at once.

Anything saved shows its folder as a button in the chat. Press it to open the library right there. "All types" in the library
shows only one kind, such as notes, steps or videos.

## Going anywhere with the keyboard

Press Ctrl+P (Cmd+P on a Mac), type a few letters and press Enter. The list finds:

- your spaces, and every page of this one, such as the library, plans and usage
- sources, by title and by the words inside them
- skills, models and effort levels

Before you type, it shows what you used last. It opens over any window and from the prompt box. On a phone it is in the
three dots menu, as **Go to anything**. The browser no longer prints with Ctrl+P while Co-Bench is in front.

Tab, Enter and Esc work in every window. Esc closes one window at a time.

## Finding your way in a long chat

Every question is a chapter. On a PC, the small lines at the left are your questions, and the list opens when you point at
them. On a phone, "Chapters" shows while you are not at the end. Days are folded, and from twelve questions on you can search.
A saved page with headings has "Chapters" too.

The line above an answer, such as "7 steps, 42 s", opens to everything the agent did for it. Workers have the same.

## Asking about what you see

You need no screenshot. "Ask about this" puts a tag in the prompt box, and then you write your question. It is on:

- an opened source, and "Select several" in the library takes more than one
- a step of a tutorial
- a picture or a PDF page
- text you highlight, in a source or in the chat

Typing `@` in the prompt box picks a source too. A question can have 10 tags. The agent gets the exact step, page, picture or
passage. Of a whole source it gets the name, and opens the parts it needs. It cannot see a moment in a video.

## Reviews of your work

Press "Review my work" on a task of a learning plan and add a photo, text or code. The review says what is good, what is missing and
what to do next, and it stays on the task, so the next one can compare. The result is "Not yet", "Partly there" or "Good
enough", and only you tick the task. Claude can misread a small or blurry picture, so every point says where to look.

Before you send it, you can say what you think of it yourself. The agent gets your view only after it has judged, so it does
not just agree with you. Then both stand side by side. Either can be wrong, and where you differ is the place to look again.

"Feedback" in the three dots menu keeps all of it in order: reviews, exercises and the tasks you finished, each with its time
and who judged. Tasks you ticked in an older version have no time. Times are always those of the device you are on.

## Exercises and drawing

Ask "quiz me on this", in any subject. The agent makes up to eight exercises that you answer in the chat: type it, fix
the mistake in place, pick one and say why, answer a talk line by line, write a text, or draw.

- **What has one right answer is checked at once**, without the agent. The rest goes to the agent in one message, after
  the last exercise.
- **You get Correct, Acceptable or Not yet**, with the reason. "I don't know" is always fine.
- **It comes back**, the next day when it was not right, and after 3, 7, 21 and 60 days when it was. It counts as
  understood when it was right on two different days. "Practice" in the three dots menu shows all of it.

The pad takes a pen, a finger or a mouse. The brush follows the pressure of a pen. For Japanese characters Co-Bench checks
the number of strokes, their order, direction and shape. It does not check how a stroke ends, such as a stop or a sweep.
Is there no pressure on Windows? Turn on Windows Ink in the settings of your tablet.

How the characters are written comes from [KanjiVG](https://kanjivg.tagaini.net) by Ulrich Apel, under CC BY-SA 3.0. See
[its license](server/strokes/LICENSE.md).

## When you are stuck

Every open task in a learning plan has an "I'm stuck" button. When you tick nothing for seven days, Co-Bench also asks once
about the next task when you open the space. That uses none of your Claude limit until you pick an answer.

## Sources that go together

Everything in the library shows the day it was saved. A work you go on with, such as a drawing, stays one item: send the next
picture in the chat and the agent adds it as a version. The item then shows the days from the first to the last, and **Versions**
shows each one with what changed. You can also ask the agent to join pictures you saved before, or to correct a day. Press
**Not the same work, take it out** when two do not belong together.

Some explanations are clear and some are not, so an opened source shows what else you saved about the same thing under **Goes with this**: what to read first, the steps for it, another explanation, or the reference you made your own work from, with one sentence on how the two differ. The agent links two sources only after reading both. It does so when it saves something new, and for older sources when you press **Look in my library**. **Made from** and **Used in** are facts, worked out from what a saved card was built on. Press the cross to remove a wrong link, and the agent does not add it again by itself.

**Find another one** looks for an explanation that is different from this one.

**Still unclear** is for when something is wrong and you can't say what. The agent asks one question at a time, which you answer by looking at pictures, by trying something small or with a photo of your own work. Then it says what it thinks the problem is, and you confirm it before it picks something that helps.

## Plans

A plan is steps to something you want to reach: a skill, a move, a trip, a job search. A space can have several. Ask for one,
such as "Plan my move", or make one yourself under "Plans" in the menu with three dots.

- A task can have a day, and it can wait for someone. **Coming up** lists what is late or due in two weeks, from every plan.
  Co-Bench shows this when you open it. It sends no notifications.
- You can change everything by hand, with Undo. The agent changes plans too, and keeps what you finished or wrote yourself.
- A plan with several parts starts as a draft, until you press "Use this plan".
- A plan that teaches you something is researched first. Each part shows the sources it builds on, or "My guess".
- A deleted plan can be restored for 30 days.

A roadmap from an older version becomes the first plan of its space, with its ticks and reviews.

## Labels

The library has one row of labels to swipe. When they do not fit, "All labels" opens a list with a search. To label a source
yourself, open it and choose "Edit labels". The agent labels sources too, but it leaves yours alone unless you ask it to
change them.

To change many at once, press "Select several", tick them or take all, and press "Labels", "Move" or "Delete". Moving and
deleting can be undone.

## Workers

The agent hands long jobs to workers, such as research, a summary of twenty sources or sorting the library, so you can
keep talking. Each one shows above the prompt box with what it does now, and
the agent tells you the result when it is done. Under "Workers" you set how many run at once, from off to four, and which
model they use. You can also say it for one job, such as "use Opus for this" or "do it yourself". Workers use the plan
that answers your chat. One that was still working when Co-Bench closed starts again only when you press "Try again".

A big topic can be split over several workers, about fifty pages in all. Ask for wide research, or pick it with `/`. You
get one result when all parts are done.

## Checked claims

When an answer rests on web pages and being wrong would cost you something, a fresh reader opens each page and looks whether
it really says that. Research always does this, and you can ask for it: "is that true?" Under the answer you see how many
claims were found on their page. Open the proof to read the exact words, and press the link to jump to them. Words that are
not on the page never count as proof. A note keeps the checks for the links in it. It shows that the page says so, not that
the page is right.

## Tables

For what piles up: a practice log, prices, words you keep missing. Ask "keep a log of my practice", or start an empty one
under "Tables" in the menu with the three dots. Every space can have them.

- You and the agent fill the same table. On a PC, press a cell to change it. On a phone, tap a row.
- Each answer shows what the agent changed, with an Undo. Taking that back leaves what you changed since.
- Mark a column "Only I fill this in" and the agent leaves it alone, unless you ask.
- A number can be shown as a chart, by a choice or over days.
- A table you delete can be restored for 30 days.

## What runs by itself

Anything you can type in the chat can also run at a set time: once, on some days of the week, or once a month. Ask for it,
such as "give me a short practice every morning at 8", or press "New" under "Repeats" in the three dots menu. There you also
change, pause, delete or start one.

- It runs in the chat, or with "Work in the background" in a worker, which is better for long jobs.
- The answer waits in its space, and "All spaces" marks what you have not seen. There are no notifications.
- When you have not seen the last answer, the next one is left out. A run also waits while the agent is answering, while it
  waits for your answer, and while your plan's limit is nearly used up.
- Nothing is deleted while you are away. The agent can only suggest it.

Co-Bench has to be running at that time. If it was off, each one catches up once when it starts.

## Your own rules

Tell the agent how you want things in a space, such as "from now on, show code in Python", or write it under "Rules" in the three
dots menu. In a space for learning, that page also shows how the subject is taught and where that comes from.

## Finding jobs, again and again

Tell the agent what work you want, such as "find backend jobs in Japan, and look again every Monday at 7". It asks what it
does not know about you, and a worker then looks at the times you set. Everything it finds is under "Jobs", in the three
dots menu:

- **Recommended**: the few to apply to now, each with the reason.
- **Your gaps**: what the ads ask for and you lack. "Learn this" starts a learning plan for it.
- **What each ad asks**: open a job to see it with the numbers, such as "5+ years of backend", next to what you have.
- **Pay**: the average, with the number of ads behind it. Nothing is estimated.
- **All jobs**: mark one as Interested, Applied or Not for me. The next search learns from your reason.

Co-Bench opens each ad itself. One without a page is not saved, and one that it could not check says so. Before each run it
closes the ads that are gone. A run waits when your plan's limit is nearly used up, and you hear only about something new.
"Run now", "Pause" and the times are on the same page. When Co-Bench was off at the set time, it runs once after the start.

It never applies for you. It does not read LinkedIn, which forbids programs, and other sites can refuse too.

## Making your Claude limit last

Each space keeps its own model, picked in the prompt box. A new one starts on Sonnet with medium effort. Pick Opus with low
effort for harder questions, and medium for a plan.

Claude reads the conversation again at every step. What it still has ready from before costs much less to read. "Usage"
shows how much was reused. It drops when you switch models in the middle of a conversation, or come back after an hour.

When you come back to a long conversation after an hour, Claude would pay for all of it again. So it starts fresh from a
short summary: your last 12 messages with the answers, and one line for each older one. Making it uses no Claude. The answer
says so above it, and the chat you see stays whole. The agent can still search and open everything that was said.

## Gemini, when Claude runs out

With a Google AI plan, Gemini can go on when your Claude plan is used up. Set it up once, on the computer or server that runs
Co-Bench:

1. Install Google's Antigravity CLI. On Linux and Mac: `curl -fsSL https://antigravity.google/cli/install.sh | bash`. In
   PowerShell on Windows: `irm https://antigravity.google/cli/install.ps1 | iex`.
2. In Co-Bench, open "Usage" and choose "Sign in to Google". Sign in there and paste the code it shows. This works from your
   phone too. `bun run gemini` in the Co-Bench folder does the same in a terminal.

At Claude's limit, the chat then offers "Continue with Gemini". Gemini answers in the same conversation, with the same library
and plans, until your Claude limit resets. Then Claude goes on and knows what Gemini said. You can also pick a Gemini model
yourself in the prompt box. If Gemini runs out first, the chat offers "Continue with Claude". The rings at the top show the
limits of the one that answers, and "Usage" shows both. Workers that Gemini starts run on Gemini.

Gemini gets Co-Bench's own tools and web search. It gets no terminal and none of your other files. Paid Google credits stay
off, so at Google's limit it stops too. What you ask Gemini, and what it reads for that, goes to Google.

## While it answers

Keep writing. What you send while an answer runs waits in a list above the prompt box, with its files, and is sent when its
turn comes. You can change or cancel it there. The list pauses when you stop an answer, when one fails, when Co-Bench is
started again, and when the agent asks you something.

## Skills

Type `/` in the prompt box to pick a skill, such as deep research. "Add or turn off skills" in the same list lets you
write your own or add them from a marketplace, which can be any public GitHub repository that holds skills. Only a
skill's own folder is copied. Its programs, hooks and connectors never run.

Pick what a new space is for: learn, research, decide, build, create or general. The agent works differently in each, and you
can change it later. It then starts with a short interview: it guesses what you want, and you confirm or correct it. You can skip any question. To stop
the interviews, turn off the Interview skill in that same list.

## How it stays on your plan

- API keys and settings for other providers are removed before Claude starts.
- The login is checked before each question is sent. Anything other than a Claude plan stops there.
- At the plan's limit, the answer stops. It also stops if Claude reports paid extra usage. That report can come
  after a request has started, so keep extra usage off in your Claude settings.

## Sound and video

Attach a recording or a short video to a question. Gemini listens or watches, and gives the times of what it finds. When
Claude answers, it asks Gemini and builds on what it heard, because Claude cannot hear. So this needs the Google sign-in
above. Ask to keep the file, and it goes in the library with what Gemini heard as its text.

One message can hold 14 MB, which is about 15 minutes of MP3 but often less than a minute of phone video. MP3, M4A, WAV, OGG,
FLAC, MP4, MOV and WebM work. Gemini can mishear, so do not take its word on fine points of pronunciation. Every recording
goes to Google.

## Work on it

| Command          | What it does                                                                  |
| ---------------- | ----------------------------------------------------------------------------- |
| `bun dev`        | Runs with live reload                                                         |
| `bun run verify` | Checks types, lint rules and formatting                                       |
| `bun fmt`        | Formats the code                                                              |
| `bun run test`   | Tests the server and library                                                  |
| `bun run e2e`    | Tests the screens in a browser. Needs `bunx playwright install chromium` once |

`bun run doubt` sends ten messages to your own Claude, five weak ideas and five good ones, and shows whether the agent doubts the weak ones
and just does the good ones. It uses a little of your Claude limit and never touches your library. Add `--without` to see the same without the
rule. Run it after you change how the agent is told to answer.

`server/` holds the engine, `web/` the page and `shared/` the types both use. The screen uses
[stealth.pm](https://www.stealth.pm) components, copied into `web/src/components/ui` (changes are listed in its `LICENSE.md`).

**Nothing may scroll sideways.** Not the page, the chat or a panel, at 320 px and wider, whatever text is in them. Only a table, code or a row
of pictures or labels scrolls sideways, inside its own frame. The browser tests check this at every picture they take, and "nothing an answer can
show is wider than a phone" fills every screen with the longest text there is. Add each new screen or card to that test.
