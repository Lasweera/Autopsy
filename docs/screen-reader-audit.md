# Screen reader audit

A script for a person to run with a screen reader. Nobody has done this yet.
The rule tests check target size, names and contrast, but they cannot say what
a screen reader sounds like or whether the order makes sense.

Use **NVDA** (free, Windows) with **Chrome** or **Edge**. Narrator also works
and is already in Windows (Win+Ctrl+Enter).

## Setup

1. Start the stack as in `docs/runbook.md` and open the web app.
2. Start NVDA (Ctrl+Alt+N). Turn on **Speech viewer** (NVDA menu, Tools) so you
   can read what was said without relying on memory.
3. Flutter on the web hides its accessibility tree until asked. On the first
   page press **Tab** once. A button named "Enable accessibility" should be
   announced; press **Enter**. If it is not announced, write that down as a
   finding.
4. Use only the keyboard: Tab, Shift+Tab, Enter, Space, arrows, Esc.

## What to check on every screen

| #   | Check   | Pass means                                                                                      |
| --- | ------- | ----------------------------------------------------------------------------------------------- |
| 1   | Title   | The screen name is spoken when you arrive                                                       |
| 2   | Order   | Tab visits things in the order a sighted user reads them                                        |
| 3   | Names   | Every button, field and switch has a name that says what it does (not "button" or "unlabelled") |
| 4   | Fields  | A field announces its label, its current value and any error                                    |
| 5   | Dialogs | Focus moves into the dialog, Esc closes it, focus returns to where it was                       |
| 6   | Changes | Saving, errors and progress are announced without moving focus                                  |
| 7   | Traps   | You can always Tab out; nothing swallows the keyboard                                           |
| 8   | Colour  | Nothing is said only by colour (severity, status): the word is spoken too                       |

## Walkthrough

Mark each step Pass, Fail or Odd, and write what NVDA said.

### 1. Sign in and account

- Sign in with the dev account (`fixtures/dev-account.md`).
- Submit an empty form: are the errors announced and tied to their fields?
- Open **Account**: password reset and confirm-email dialogs (checks 4, 5, 6).

### 2. Projects and a project

- Open the project list, then **Fintech demo**.
- Reach every button in the Records area, including **Trace collector**.
- Check that the overview card figures are read with their meaning, not as bare numbers.

### 3. Version screen

- Open a version. The component list is the text alternative to the drawing,
  so it must be complete and in a sensible order.

### 4. Graph

- Under 150 components the nodes should be reachable. Can you select one,
  open its panel and edit it by keyboard alone?
- Over 150 components the drawing says "Drawing of N components. The version
  screen lists them as text." Check that this is spoken once and does not trap you.
- **Overview map** is named; check it does not get in the way.
- Search dialog (check 5), then undo and redo.

### 5. Findings and investigations

- Run an investigation. Is progress announced (check 6)?
- Walk a finding: severity is read as a word (check 8); the evidence and the
  dependency path can be reached.
- Open **Impact**, then **Explain** (the AI explainer).

### 6. Scenarios and simulation

- Create a scenario, run it, read the result.

### 7. Compare, drift, availability

- Compare two versions. Differences must be read as added / removed / changed,
  not only coloured.
- Open Drift and Availability, including their empty states.

### 8. Decisions, assumptions, evidence, policies

- Add a decision, an assumption and an evidence item.
- Check the date and choice controls are usable without a mouse.

### 9. Reports

- Open a saved report, use **Copy** and **Download PDF**.
- Check that the buttons say what they did afterwards.

### 10. Trace collector and members

- Create a token. The one-time dialog must read the token, and say that it will not be shown again.
- Revoke it (confirm dialog, check 5).
- Open Members and Activity.

## Results

Copy the table and fill it in. One row per problem.

| Screen | Step | Said by NVDA | Should say | Severity (blocks / hard / minor) |
| ------ | ---- | ------------ | ---------- | -------------------------------- |
|        |      |              |            |                                  |

Send the filled table back. Problems that block a task get fixed first, and
each fix gets a widget test so it stays fixed.

## Out of scope

- Voice Over on Mac and iOS, TalkBack on Android: the app is a web app aimed at desktop use.
- Mobile layouts.
