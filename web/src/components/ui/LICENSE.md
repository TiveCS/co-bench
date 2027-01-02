The components in this folder, `../../lib` and `../../styles/stealth.css` come from
Stealth UI (https://www.stealth.pm), used under the MIT License. They are unmodified copies, except for nine that we own from here on:

- `prompt-input.tsx`: text is 16px on every screen, with matching line heights. It says so when Firefox passes on only one pasted file, and it can send while an answer is running. An attachment can also be a tag, which is something to ask about and not a file. It takes buttons of ours beside the paperclip. A long text is measured only as far as the box can show it.
- `onboarding-checklist.tsx`: only the task rows, so the card around them can be any other component. A row can have a short line under its title.
- `morph-dialog.tsx`: the hidden copy that a card leaves while it is open is a block like the card itself. As inline text it was wider than a phone. What is taller than the screen scrolls, and the close button stays in view.
- `two-step-confirm.tsx`: the hidden copies that measure its labels no longer stick out of the button.
- `sheet.tsx`: its body never scrolls sideways.
- `button.tsx`: a long label can be cut short when there is no room for it.
- `lightbox.tsx`: dims what is behind it, also when it opens on top of another dialog. It takes a button of ours beside zoom and close.
- `command-palette.tsx`: it tells what is typed, so results can also come from the server.
- `toc.tsx`: text is 13 and 14px and a long title takes two lines. A long list opens at the place you are, and stays still while you search.
