The components in this folder, `../../lib` and `../../styles/stealth.css` come from
Stealth UI (https://www.stealth.pm), used under the MIT License. They are unmodified copies, except for three that we own from here on:

- `prompt-input.tsx`: text is 16px on every screen, with matching line heights. It says so when Firefox passes on only one pasted file, and it can send while an answer is running. An attachment can also be a tag, which is something to ask about and not a file.
- `onboarding-checklist.tsx`: only the task rows, so the card around them can be any other component.
- `lightbox.tsx`: dims what is behind it, also when it opens on top of another dialog. It takes a button of ours beside zoom and close.
