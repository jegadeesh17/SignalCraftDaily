# SignalCraft Daily: product specification

What the game does, stated as player journeys and testable acceptance criteria. How it is built lives in [architecture](ARCHITECTURE.md); why lives in [decisions](DECISIONS.md).

## 1. Summary

- **Vision:** a tactile daily logic puzzle that needs no words, played inside a Reddit post. Each day there is one hand-made 6x6 circuit board. The player places a few parts so that coloured pulses travel from emitters to targets of the matching colour, then tries to meet or beat Par (the fewest parts our own solution used). There is no timer: players compare part counts, never speed.
- **Posture:** Prototype. We build the thinnest slice that works, with unit tests for the core logic and no browser end-to-end suite. Because the game is a hackathon entry judged on polish, every UX state below is specified exactly.
- **Target persona:** Reddit users scrolling the feed on mobile and desktop, and judges who open the demo post cold, with no instructions.
- **Platform:** a Devvit Web interactive post. It has an inline splash card in the feed and an expanded game view.
- **Theme:** an original mid-century railway signal-box panel (see `DESIGN.md`). The game is not themed around Reddit, Snoo or karma.
- **Milestones:** **M1** is a playable daily puzzle (engine, board, tutorial, server-verified save, 5 puzzles). **M2** is the Reddit loop and polish (daily auto-post, streaks, flair, comment share, stats, logged-out polish, sound, a reveal option, and enough puzzles to cover the judging window). **Stretch** is a level studio, built only if M1 and M2 are done with time left.

## 2. Puzzle rules

The rules engine is a pure, deterministic function from (puzzle, placements) to an outcome. The client and the server share it, so the server can replay any solve.

### 2.1 Board and cells

- The board is a 6x6 grid. Rows run 0-5 from top to bottom, columns 0-5 from left to right. Directions are North, East, South and West.
- Each cell has exactly one type:
  - **Empty:** the player may place one part here. With no part, a pulse passes straight through.
  - **Blocked:** an obstacle. Nothing can be placed on it, and a pulse that enters it stops.
  - **Emitter:** sits only on an edge cell that is not a corner. It has a colour and fires inward, perpendicular to its edge. Nothing can be placed on it, and a pulse that enters it stops.
  - **Target:** has a colour. It accepts pulses from any side and absorbs them. Nothing can be placed on it.
- A puzzle has 1-3 emitters, 1-4 targets and 0-8 blocked cells.
- "Target" and "#N" are rule terms used in this document and in code. Player-facing copy says "lamp" for a target and "No. N" for the puzzle number.

### 2.2 Colours

- There are two colours: **Amber**, always drawn with a circle, and **Cyan**, always drawn with a square. Emitters, targets and moving pulses all show both the colour and the shape, so no rule depends on seeing colour.
- A wrong-colour hit is also marked with a cross glyph, not only a colour flash.

### 2.3 Parts

The player places a part on an Empty cell. A pulse moving East enters a cell through the cell's West side, and so on for the other directions.

| Part | Behaviour | Orientations (tap cycles clockwise) | Default when placed |
|---|---|---|---|
| **Bend** (wire turn) | Joins two adjacent sides. A pulse that enters through one joined side leaves through the other. A pulse that enters through any other side stops. | 4 (W-S, N-W, E-N, S-E) | joins West and South |
| **Splitter** | Has one input side. A pulse that enters through the input leaves as two pulses of the same colour through the two sides perpendicular to the input. A pulse that enters through any other side stops. | 4 (input W, N, E, S) | input West, outputs North and South |
| **Bridge** | Pulses pass straight through on both axes. One horizontal and one vertical pulse may cross here without a short. | none | - |
| **Inverter** | The pulse passes straight through from any side, and its colour swaps (Amber becomes Cyan, Cyan becomes Amber). | none | - |

There is no straight-wire part: an Empty cell already carries a pulse straight on, so a straight piece could never change an outcome. See the open questions.

### 2.4 Pulse stepping

1. **Step 0:** each emitter creates one pulse of its colour on its own cell, heading in its firing direction.
2. **Each later step:** every live pulse moves one cell in its heading, and the cell it enters then acts on it:
   - **Off the board:** the pulse ends. This is a *leak* at the edge.
   - **Blocked or Emitter:** the pulse ends. This is a *leak*.
   - **Target:** the pulse is absorbed. If the colours match, the target is *lit*. If they differ, it is a *wrong hit*.
   - **Empty:** the pulse keeps its heading.
   - **Bend, Splitter, Bridge, Inverter:** as in the table. A pulse that enters a part through a side the part does not accept ends as a *leak*.
3. **Merging:** pulses that share the same cell, heading and colour in the same step merge into one pulse.
4. **Loop guard:** a pulse ends when its (cell, heading, colour) state already occurred earlier in the run. This guarantees the run ends. There are at most 288 states.
5. The run ends when no live pulses remain. Pulses never stop early because of a short; shorts are judged after the run.

The loop guard and pulse merging are safety rules that the current parts kit never triggers; they stay so that future parts cannot hang a run.

### 2.5 Shorts (crossed wires)

- Only Empty cells and cells holding a part have channels. Blocked, Emitter and Target cells never short.
- A Bridge has two channels: one horizontal and one vertical. Every other Empty or part cell has one channel.
- Only pulses the cell accepts count towards a short. A pulse that ends as a leak there does not count: two leaks into the same Blocked cell, or a pulse that hits the back of a Bend, are not shorts.
- A channel is **shorted** if, during the run, either of these happens:
  - pulses of both colours enter it. For an Inverter this means the colour on entry.
  - on an Empty or Inverter cell, pulses travel along both axes (horizontal and vertical).
- Pulses that travel the same axis in opposite directions with the same colour do not short.

### 2.6 Outcome and solved

- A target is **lit cleanly** when at least one pulse of its colour reached it and no pulse of the other colour reached it during the run.
- A run **solves** the puzzle when every target is lit cleanly and no channel is shorted.
- Leaks are shown on the board but never stop a run from solving.
- **Parts used** is the number of parts on the board at the time of the solving run.
- **Par** is the number of parts in our own solution for that puzzle. Players can beat it.
- **Rank** (the best result counts):
  - *Under Par:* parts used < Par.
  - *Par:* parts used = Par.
  - *Solved:* parts used > Par.

### 2.7 Puzzle content

- Each puzzle defines its board, its tray (a count per part type), a difficulty from 1 to 3, and our own solution. Par is the number of parts in that solution.
- The tray holds at least as many of each part as our solution uses, and in total 1 to 4 more parts than Par.
- The solution is never sent to the client until the player reveals it.
- From M1 onwards, including the first 5 puzzles, we make every puzzle on a dev-only authoring page. It uses the same engine to compute Par from the solution we place, refuses to save an invalid puzzle, and is never part of the build players receive.
- **M1:** 5 puzzles.
- **M2:** at least **21 puzzles**, numbered #1 to #21, one per UTC date from the launch date, 2026-12-08, to 2026-12-28. This covers submission on 2026-12-09, the roughly two-week judging window to about 2026-12-23, and a 5-day margin.
- **Difficulty by UTC weekday:** Monday and Tuesday 1, Wednesday and Thursday 2, Friday to Sunday 3.
- **Puzzle date:** puzzle #N belongs to the UTC date `launch date + (N - 1) days`. The day changes at 00:00 UTC.

## 3. User journeys

### J1. Discover in the feed (splash view)
1. The player scrolls past the post. The inline card shows "SignalCraft", "No. N", "Par P", difficulty pips, a mini preview of the board (emitters, lamps and blocks, with no parts), the solver count (M2) and a Play button.
   **M2:** a logged-in player also sees their current streak on the card; a logged-out player sees a distinct logged-out card with its own message (AC-113, AC-114).
2. The player taps Play, and the expanded game view opens.

### J2. First-time tutorial
1. A new player gets a 3x3 board with one emitter and one target. A pointer animation shows "Tap to place".
2. The player taps the pointed-at cell, and a Bend appears facing the wrong way. The hint changes to "Tap again to rotate".
3. The player rotates the Bend until it joins the emitter to the target. The Run button pulses with the hint "Run it".
4. The pulse travels and the lamp lights. The tutorial counts as done from this moment. The practice board stays on screen with the lit lamp, and a strip appears: "You did it", "Place, turn, run. Now the real one." and a "Play today's puzzle" button, which takes focus. Skip tutorial and the RUN lever are hidden while the strip shows. Nothing advances until the player taps the button, which opens today's puzzle. Before the solve, the player can skip the tutorial at any point.
5. The first part the player places in the real puzzle shows a one-time hint: "Hold or drag off to remove" (on desktop, "Right-click or drag off to remove").

### J3. Build and run
1. The player sees the 6x6 board, a parts tray with remaining counts (Bend is selected by default), a Run pulse button and a Clear button.
2. The player selects a part, taps Empty cells to place it, taps placed parts to rotate them and long-presses (450 ms) to remove them. They can also drag a part from the tray onto an Empty cell, drag a placed part to another Empty cell to move it, or drag it off the board to remove it. A press becomes a drag once it moves 8 px. A part whose count reaches 0 cannot be placed until one is removed.
3. The player taps Run pulse. The pulses animate step by step, lit targets glow, wrong hits flash with a cross, shorts spark, and leaks fade out where they stop.
4. If the puzzle is not solved, a status line explains what happened (for example "2 of 3 lamps lit · 1 crossed wire"). The trails stay on the board until the next edit, and the player edits and runs again. Runs are unlimited, with no penalty and no timer.

### J4. Solve and end card
1. A solving run plays a short success sweep, and then the end card appears.
2. **M1 end card:** rank, "P parts · Par Q" and Improve.
3. **M2 end card adds:** streak, "X% of N solvers hit Par", Share, a countdown to the next puzzle and, after the player's first on-day solve, a one-tap "Show my streak as flair" prompt (later a small flair toggle).
4. In the background, the server replays the solve and saves it. The player sees save problems only as a small note.

### J5. Improve
1. From the end card, the player taps Improve and returns to the board with their best solution in place.
2. If they solve it with fewer parts, the best score, the rank and the stats update. Otherwise, the end card says "Best stays at P".

### J6. Returning player
1. A player who already solved the puzzle opens the post and lands on the end card with their best board shown. Improve is available.
2. A player who placed parts but did not solve gets their board back on the same device.
3. **M2:** a player who revealed the solution sees a "Revealed" end card.

### J7. Logged-out player
1. The player can play everything, including the tutorial. Nothing is saved on the server.
2. **M2:** the end card shows the rank and "Log in to keep your streak" (which opens Reddit's login prompt), and Share falls back to copyable text.
3. **M2:** in the feed, the splash card has a distinct logged-out look and message and shows no streak (AC-114).

### J8. Daily cycle and streaks (M2)
1. At 00:00 UTC the app posts that day's puzzle on its own.
2. The player solves it that UTC day and their streak grows. A missed day breaks the streak.
3. Opening an older daily post plays that post's own puzzle, labelled "Archive". It can be solved and improved, but it never changes the streak.

### J9. Share and flair (M2)
1. On the end card, the player taps Share. A spoiler-free comment is posted from their own account on the puzzle post. The button then reads "Shared", and a quoted block, "Comment posted on this puzzle", shows the comment text as the server returned it. The confirmation belongs to the part count that was shared: it disappears when the player improves, and it is not shown again on a later visit.
2. If the player declines the permission or posting fails, a copy box with the same text appears instead.
3. After their first on-day solve, the player sees a one-tap "Show my streak as flair" prompt. It notes, as neutral information rather than an error, if it would replace flair they already have. If they accept, their subreddit flair shows their streak. They can change the choice from the end card at any time, and turning it off restores their previous flair text.

### J10. Reveal (M2)
1. After at least one run, the player taps "Reveal solution" and confirms a dialog that states the streak cost.
2. The board shows our solution. The puzzle counts as played but not solved.

### J11. Level studio (stretch, only if time allows)
1. A player builds a 6x6 board, places emitters, targets and blocks, and solves it themselves.
2. Their own solution sets Par, and they post it as a new community puzzle post. Community puzzles never affect streaks or daily stats.

## 4. Acceptance criteria

Every criterion is tagged M1, M2 or Stretch, and each must be checkable by an automated test (engine unit tests, server route tests with mocked platform APIs, or component tests).

### 4.1 Rules engine

- AC-1 [M1] Given an Amber emitter firing East and an Amber target in the same row with only Empty cells between them, When the run executes, Then the target is lit cleanly and the outcome is solved.
- AC-2 [M1] Given a Bend joining West and South, When a pulse heading East enters it, Then the pulse leaves heading South.
- AC-3 [M1] Given a Bend joining West and South, When a pulse heading South enters it through its North side, Then the pulse ends as a leak at that cell and the run can still solve if every target is lit cleanly.
- AC-4 [M1] Given a Splitter with input West, When an Amber pulse heading East enters it, Then two Amber pulses leave, one heading North and one heading South.
- AC-5 [M1] Given a Splitter with input West, When a pulse enters it through its North, East or South side, Then the pulse ends as a leak.
- AC-6 [M1] Given an Inverter, When an Amber pulse enters it from any side, Then a Cyan pulse leaves on the same heading, and the reverse holds for Cyan.
- AC-7 [M1] Given a Bridge crossed by one horizontal and one vertical pulse, When the run ends, Then no short is reported at the Bridge.
- AC-8 [M1] Given an Empty cell crossed by a horizontal and a vertical pulse, When the run ends, Then that cell is reported shorted and the outcome is not solved even if every target is lit.
- AC-9 [M1] Given any one channel entered by both an Amber and a Cyan pulse, When the run ends, Then that channel is reported shorted and the outcome is not solved.
- AC-103 [M1] Given two pulses that end as leaks in the same Blocked cell, or a pulse that ends against the back of a Bend while another pulse passes through that Bend, When the run ends, Then no short is reported at that cell.
- AC-10 [M1] Given a target hit by a pulse of the other colour, When the run ends, Then a wrong hit is reported at that target and the outcome is not solved, even if a matching pulse also reached it.
- AC-11 [M1] Given pulses that leave the board, enter a Blocked cell or enter an Emitter, When the run ends, Then each is reported as a leak with its stop position, and the outcome is solved if every target is lit cleanly and nothing is shorted.
- AC-12 [M1] Given the engine's stepping loop fed a pulse whose moves lead back to a state it already occupied (a cycle the current parts kit cannot produce from an emitter, so the test drives the stepping loop directly), When the run executes, Then it ends within 288 steps and reports that pulse as ended by the loop guard; and Given any legal placements, When the run executes, Then it ends within 288 steps.
- AC-13 [M1] Given the same puzzle and placements, When the engine runs twice (once as the client build and once as the server build), Then the step traces and outcomes are identical.
- AC-14 [M1] Given a puzzle, When placements are validated, Then a placement on a Blocked, Emitter or Target cell, a second part on one cell, or more of a part than the tray allows is rejected.
- AC-15 [M1] Given a solving run with k parts on the board, When the outcome is computed, Then parts used equals k and the rank is Under Par if k < Par, Par if k = Par and Solved if k > Par.

### 4.2 Puzzle content

- AC-16 [M1] Given the puzzle library, When the content test runs, Then it holds at least 5 puzzles, and for each one our solution passes validation, solves, uses exactly Par parts and fits the tray counts, while the empty board does not solve.
- AC-17 [M2] Given the puzzle library, When the content test runs, Then puzzles #1 to #21 exist with no gaps, all pass the checks in AC-16, no two share a layout, the tray total is Par + 1 to Par + 4, and each difficulty matches its date's weekday rule.
- AC-110 [M1] Given the dev-only authoring page, When the designer places a solution and runs it, Then Par is computed by the engine as the number of parts in the solving placement; a puzzle that fails validation (AC-16) cannot be saved; and a production build contains no authoring page code or entry point.
- AC-18 [M1] Given any puzzle request from the client, When the server responds before a reveal, Then the payload contains no solution data.

### 4.3 Splash view

AC-113 and AC-114 need the server to give the splash the player's current streak and whether the player is logged in; the shape of that data is defined in the [architecture](ARCHITECTURE.md).

- AC-19 [M1] Given a puzzle post in the feed, When the splash renders, Then it shows "SignalCraft", "No. N", "Par P", difficulty pips, a mini board preview with no parts, and a Play button, and the text "#N" does not appear.
- AC-20 [M2] Given a puzzle with S logged-in solvers, When the splash renders, Then it shows "S solved", or "Be the first to solve" when S is 0.
- AC-21 [M2] Given a logged-in player who solved this puzzle, When the splash renders, Then it also shows their rank and best part count.
- AC-22 [M1] Given the splash, When the player taps Play, Then the expanded game view opens.
- AC-113 [M2] Given a logged-in player with current streak S (0 after a missed day, as in AC-76), When the splash renders, Then it shows S as their streak, including when S is 0, and shows no logged-out message.
- AC-114 [M2] Given a logged-out viewer, When the splash renders, Then it uses the logged-out appearance (visibly different from the logged-in card) with a logged-out message, shows no streak, rank or best part count, and still offers Play.

### 4.4 Tutorial

- AC-23 [M1] Given a player with no tutorial-done record, When the expanded view opens, Then the 3x3 tutorial starts before the daily puzzle.
- AC-24 [M1] Given the tutorial, When the player places the Bend, rotates it into the right position and runs, Then the lamp lights, the practice board stays on screen with the lit lamp, a strip shows "You did it", "Place, turn, run. Now the real one." and a "Play today's puzzle" button, and that button has keyboard focus.
- AC-115 [M1] Given the "You did it" strip is showing, When the player does anything other than activate "Play today's puzzle" (including waiting), Then the daily puzzle does not open, and Skip tutorial and the RUN lever are not shown; When the player taps or presses Enter on "Play today's puzzle", Then the daily puzzle opens.
- AC-116 [M1] Given the tutorial solve has just happened, When the player closes the view while the "You did it" strip shows and opens a puzzle post again, Then the tutorial does not start, because it was marked done at the moment of the solve.
- AC-25 [M1] Given the tutorial, When any hint shows, Then it has at most 6 words and no modal dialog blocks the board.
- AC-26 [M1] Given the tutorial, When the player taps Skip, Then the daily puzzle opens and the tutorial is marked done.
- AC-27 [M1] Given a finished tutorial (saved per user when logged in, in local storage when logged out), When the player opens any puzzle post, Then the tutorial does not start, and the "?" button replays it.
- AC-28 [M1] Given the player's first placement in a real puzzle, When the part appears, Then a one-time "Hold or drag off to remove" hint shows ("Right-click or drag off to remove" on pointer devices).

### 4.5 Board interaction

- AC-29 [M1] Given the board, When it renders, Then the tray lists every part type in the puzzle with its remaining count, and Bend is selected (or the first available part if Bend is not in the tray).
- AC-30 [M1] Given a selected part with count > 0, When the player taps an Empty cell, Then the part is placed in its default orientation and its count drops by 1.
- AC-31 [M1] Given a placed Bend or Splitter, When the player taps it, Then it rotates 90 degrees clockwise and no count changes, whichever part is selected.
- AC-32 [M1] Given a placed Bridge or Inverter, When the player taps it, Then its orientation is unchanged and a short nudge animation plays.
- AC-33 [M1] Given a placed part, When the player presses and holds on it for at least 450 ms, Then it is removed and its count rises by 1.
- AC-34 [M1] Given a part whose count is 0, When the tray renders, Then it shows "0" and looks disabled, tapping an Empty cell with it selected places nothing and shakes its tray item, and dragging from it starts no drag.
- AC-35 [M1] Given a part at count 0, When one of that part is removed from the board, Then its tray item is enabled again with count 1.
- AC-36 [M1] Given a Blocked, Emitter or Target cell, When the player taps it, Then nothing is placed and no count changes.
- AC-37 [M1] Given a pointer device, When the player clicks, right-clicks or holds the mouse button on a cell, Then this acts as a tap, as a removal (with the browser context menu suppressed on the board) and as a long-press, respectively, and mouse drags behave as the touch drags in AC-104 to AC-107.
- AC-38 [M1] Given keyboard focus on the board, When the player uses the arrow keys, Enter or Space, Delete or Backspace, the keys 1-4 and R, Then they move the visible focus cell, place or rotate, remove, select the tray part with that number, and run, respectively.
- AC-104 [M1] Given a tray part with count > 0, When the player drags it from the tray and drops it on an Empty cell, Then the part is placed there in its default orientation and its count drops by 1.
- AC-105 [M1] Given a placed part, When the player drags it to another Empty cell, Then it moves there with its orientation kept and no count changes.
- AC-106 [M1] Given a placed part, When the player drags it off the board and releases, Then it is removed and its count rises by 1.
- AC-107 [M1] Given a drag, When it is dropped on a Blocked, Emitter, Target or occupied cell, or a tray drag is dropped off the board, Then the part snaps back to where it came from with a shake and nothing changes.
- AC-108 [M1] Given a press on a placed part, When the pointer moves less than 8 px before release, Then it acts as a tap (rotate), or as a long-press (remove) if held still for 450 ms. When it moves 8 px or more, it becomes a drag and no rotate or remove fires.
- AC-109 [M1] Given keyboard focus on a placed part, When the player presses M, moves with the arrow keys and presses Enter, Then the part moves to the focused Empty cell as in AC-105, and Escape cancels the move with nothing changed.
- AC-39 [M1] Given parts on the board, When the player taps Clear and confirms, Then all parts are removed and every tray count is restored.
- AC-40 [M1] Given an animating run, When the player taps or presses a key on the board, Then the board does not change and the run jumps to its final state.

### 4.6 Run animation and feedback

- AC-41 [M1] Given a run, When it animates, Then pulses advance one cell per step at a fixed interval of at most 150 ms, each drawn with its colour and shape, and Run pulse is disabled until the run ends.
- AC-42 [M1] Given a finished run, When results show, Then lit targets glow, wrong hits flash with a cross glyph, shorted cells show a spark icon, and each leak shows a fade marker at its stop position.
- AC-43 [M1] Given a run that did not solve, When it ends, Then a status line states the lit-lamp count out of the total in the form "L of T lamps lit" (never "targets"), followed by any wrong hits and crossed wires, the trails stay until the next edit, and the player can run again at once.
- AC-44 [M1] Given any game state, When the screen renders, Then no timer, clock or run limit is shown, and no stat uses solve time.
- AC-45 [M1] Given an empty board, When the player runs, Then the run executes and shows its result normally.

### 4.7 Solved state and end card

- AC-46 [M1] Given a solving run, When it ends, Then a success sweep plays and the end card appears within 1.5 s.
- AC-47 [M1] Given the end card, When it renders, Then it shows the rank label, "P parts · Par Q" and an Improve button.
- AC-48 [M2] Given a logged-in solver, When the end card renders, Then it also shows the current streak, "X% of N solvers hit Par", Share, the flair prompt or toggle (AC-80) and a countdown to the next 00:00 UTC.
- AC-49 [M2] Given the countdown, When it reaches zero, Then it is replaced by "New puzzle is live".

### 4.8 Server verification and saving

- AC-50 [M1] Given a logged-in player's solving run, When the client saves, Then it sends the puzzle number and the placements only, and the server replays them with the shared engine, works out parts used itself and stores the result if it is better than the stored best.
- AC-51 [M1] Given placements that the server replay finds not solved or invalid (see AC-14), When the save is processed, Then the server rejects it without storing anything, and the client shows "Couldn't verify, try again", keeps the board and does not show the end card.
- AC-52 [M1] Given a save that fails because of the network or a server error, When this happens, Then the board and end card stay, a small "Not saved yet" note shows, and the client retries automatically after 2, 4 and 8 seconds, removing the note when a retry succeeds.
- AC-53 [M1] Given all automatic retries have failed, When the note shows, Then it offers "Retry", and the pending result is kept in local storage and resent the next time the post opens.
- AC-54 [M1] Given the same verified result submitted twice, When the server processes it, Then the stored best and the stats change only once.
- AC-55 [M1] Given a request with a puzzle number that does not match the post, When the server processes it, Then it rejects the request.

### 4.9 Improve

- AC-56 [M1] Given the end card, When the player taps Improve, Then the board shows their best solution, and tray counts reflect the parts on it.
- AC-57 [M1] Given Improve mode, When the player solves with fewer parts than their best, Then the stored best, the rank shown and (in M2) the stats update to the new result.
- AC-58 [M1] Given Improve mode, When the player solves with the same number of parts or more, Then the best is unchanged and the end card says "Best stays at P".
- AC-59 [M1] Given Improve mode, When the player leaves without solving, Then the best and rank are unchanged.

### 4.10 Returning player

- AC-60 [M1] Given a logged-in player who solved this puzzle, When they open the expanded view, Then it opens straight on the end card with their best board visible, Improve is available and the tutorial does not start.
- AC-61 [M1] Given an unsolved board with placements on this device, When the player reopens the same puzzle, Then the placements and tray counts are restored.
- AC-62 [M2] Given a player who revealed this puzzle, When they open it, Then they see a "Revealed" end card with our solution on the board, and no Improve or Share.

### 4.11 Logged-out play

- AC-63 [M1] Given a logged-out player, When they play, run and solve, Then everything works as for a logged-in player and no save request is sent.
- AC-64 [M2] Given a logged-out solver, When the end card renders, Then it shows the rank, parts and Par, read-only stats and "Log in to keep your streak", which opens Reddit's login prompt, and it shows no streak, flair prompt or flair toggle.
- AC-65 [M2] Given a logged-out solver, When they tap Share, Then the copy-text fallback opens (as in AC-82), without a streak line.
- AC-66 [M2] Given logged-out solves, When stats are computed, Then they are not counted.

### 4.12 Daily post and puzzle date

- AC-67 [M2] Given the launch date of 2026-12-08, When the app works out the puzzle for a UTC date D, Then it is #N with N = (D - launch date in days) + 1, and the date changes at 00:00 UTC.
- AC-68 [M2] Given the daily job fires at 00:00 UTC, When puzzle #N exists for that date, Then the app creates a post titled "SignalCraft #N · daily circuit puzzle · Par P", bound permanently to #N.
- AC-69 [M2] Given a post already bound to puzzle #N, When the daily job or the moderator menu item asks for #N again, Then no second post is created (one post per puzzle number), and the menu item opens the existing post.
- AC-70 [M2] Given no puzzle exists for today's date, When the daily job fires, Then no post is created, an error is logged and the job completes without throwing.
- AC-71 [M2] Given an app install or upgrade, When the install or upgrade handler runs, Then the app lists the scheduled jobs and cancels every job that is a duplicate of or not in the current daily-post definition, so exactly one daily-post job remains. Removing a job from the config does not unregister it, and an upgrade re-registers jobs with new ids.
- AC-72 [M1] Given a moderator, When they use the subreddit menu item "Create SignalCraft post", Then they can choose a puzzle number (default: today's), and a post bound to that puzzle is created if none exists yet; otherwise the existing post opens (AC-69).
- AC-73 [M2] Given a daily post whose puzzle date is before today (UTC), When it opens, Then it plays its own puzzle and shows an "Archive · No. N" label.

### 4.13 Streaks

- AC-74 [M2] Given a logged-in player whose last on-day solve was #N-1, When the server verifies their first solve of #N during #N's UTC date, Then the streak becomes the previous value + 1.
- AC-75 [M2] Given a logged-in player with no on-day solve of #N-1, When the server verifies their first solve of #N during #N's UTC date, Then the streak becomes 1.
- AC-76 [M2] Given a player whose last on-day solve is older than yesterday (UTC), When their streak is shown, Then it shows 0.
- AC-77 [M2] Given a solve or Improve on a puzzle outside its UTC date, or an Improve on any puzzle, When it is saved, Then the streak is unchanged.
- AC-78 [M2] Given a player who reveals #N during #N's UTC date, When the reveal is confirmed, Then the streak becomes 0.
- AC-79 [M2] Given an on-day check, When the server decides whether a solve was on its puzzle date, Then it uses the server time at which the verified save was received.

### 4.14 Flair

- AC-80 [M2] Given a logged-in player who has never answered the flair prompt, When their first on-day solve is verified, Then the end card shows a one-tap "Show my streak as flair" prompt with a "Not now" option. If they already have flair that is not our streak text, the prompt notes that it will be replaced (styled as in AC-117).
- AC-111 [M2] Given the flair prompt, When the player accepts, Then their previous flair text is stored, their flair is set to "SignalCraft streak S", the choice "on" is stored per user, and flair is set again after each later streak change. When they tap "Not now", the choice "off" is stored and the prompt never shows again.
- AC-112 [M2] Given a stored flair choice, When the player opens the end card, Then a small toggle shows that choice and changes it. Turning flair off restores the previous flair text (or clears the flair if there was none), and turning it on behaves as accepting in AC-111.
- AC-117 [M2] Given a player with flair that is not our streak text, When the flair prompt shows its "replaces your current flair" note, Then the note uses the neutral informational style and is not announced as an alert; Given a flair request fails because the server cannot be reached, When the error shows, Then it uses the error style and is announced as an alert.
- AC-81 [M2] Given the flair update fails (for example, user flair is disabled in the subreddit), When this happens, Then the end card still renders, the game shows no error dialog, the failure is logged, and the prompt or toggle is replaced by "Flair unavailable here".

### 4.15 Share comment

- AC-82 [M2] Given a solve, When the share text is built, Then it is exactly three lines: "SignalCraft #N · <rank>", "<k> parts (Par P) · streak S" and one emoji per part used, in tray order (Bend ↪️, Splitter 🔀, Bridge 🌉, Inverter 🔄). It contains no cell coordinates, orientations or placement order.
- AC-83 [M2] Given a logged-in solver and permission to comment as the player, When they tap Share, Then the comment is posted from their account on this puzzle's post, the button reads "Shared", and a quoted block labelled "Comment posted on this puzzle" shows the comment text returned by the server.
- AC-118 [M2] Given a share confirmation shown for a best of k parts, When the player improves to fewer than k parts, Then the confirmation block disappears and Share is enabled again (AC-85); Given a player who shared in an earlier visit, When they open the end card again, Then no confirmation block or posted text is shown.
- AC-84 [M2] Given the player declines the comment permission or posting fails, When they tap Share, Then a copy box with the share text and a Copy button appears, and Copy puts the text on the clipboard and shows "Copied, paste it in the comments".
- AC-85 [M2] Given the player already shared, When they improve their best, Then Share is enabled again with the new text.
- AC-86 [M2] Given an unsolved or revealed puzzle, When the screen renders, Then Share is not shown.

### 4.16 Stats

- AC-87 [M2] Given the verified results for a puzzle, When stats are computed, Then N is the number of distinct logged-in solvers, and "% hit Par" is the share of them whose best is at or under Par, rounded to a whole number and counting each player once by their best. When N < 5, the end card shows "Early solver · N solved" instead of the percentage.
- AC-88 [M2] Given a player whose improved best moves from above Par to Par, When stats are next read, Then the "% hit Par" figure includes them, and N is unchanged.

### 4.17 Reveal solution

- AC-89 [M2] Given an unsolved puzzle with at least one run, When the player taps "Reveal solution", Then a confirmation dialog shows, and on today's puzzle it says the streak will reset. Before the first run, the client does not show "Reveal solution". This gate is enforced in the client only, because the server does not track runs.
- AC-90 [M2] Given a confirmed reveal, When it completes, Then the server returns our solution, the board shows it, the player's state for the puzzle becomes "Revealed" (played, not solved), and that state counts in no solver stats and never changes back to solved.

### 4.18 Sound

- AC-91 [M2] Given sound is on, When the player places, rotates or removes a part, runs, or solves, Then each plays a distinct short sound, and no sound plays before the first user interaction.
- AC-92 [M2] Given the mute toggle, When the player switches it, Then sound stops at once and the setting persists on this device.

### 4.19 Level studio (stretch)

- AC-93 [Stretch] Given a studio board, When the creator tries to post it, Then posting is blocked until their own run solves it, and the posted Par equals the parts in that solution.
- AC-94 [Stretch] Given a community puzzle post, When it is solved, Then neither streaks nor daily-puzzle stats change.

### 4.20 Non-functional

- AC-95 [M1] Given a 320x568 viewport in the expanded view, When the puzzle renders, Then the board, tray and Run pulse fit without scrolling, and every board cell is at least 44x44 CSS px.
- AC-96 [M1] Given the inline feed card, When the splash renders at widths from 320 px to 640 px, Then it fits without scrolling or clipped text.
- AC-97 [M1] Given a desktop viewport, When the expanded view renders, Then the game is centred, at most 560 px wide, and fully playable with mouse alone and with keyboard alone.
- AC-98 [M1] Given the operating system setting "reduce motion", When a run executes, Then pulses do not travel, the final trails and results appear at once, and the success sweep and shakes are replaced by static highlights.
- AC-99 [M1] Given a screen reader, When the board is focused, Then each cell has a label (for example "Row 3, column 4, Bend, joins West and South"), and each run result is announced through a live region.
- AC-100 [M1] Given the colour palette, When contrast is checked, Then text meets WCAG AA (4.5:1), and the Amber and Cyan shapes keep 3:1 against the board.
- AC-101 [M1] Given a production build, When bundle sizes are checked, Then the splash bundle is at most 100 KB gzipped and the game bundle at most 250 KB gzipped, excluding audio.
- AC-102 [M1] Given the running app, When its network traffic is inspected, Then it calls only its own server and platform APIs, and stores only Reddit user ids, game results, streaks and preferences.

## 5. Non-functional requirements

- **Mobile first:** we design for portrait phones in both the inline card and the expanded view. Desktop is a centred layout of the same UI (AC-95 to AC-97).
- **Accessibility:** colour is always paired with a shape, the game is fully playable by keyboard, it honours reduced motion, cells have screen-reader labels, and text meets AA contrast (AC-98 to AC-100).
- **Fast load:** the splash renders without the game engine or audio, and the game view is interactive within 2 s on a mid-range phone on 4G (budget in AC-101).
- **Devvit rules:** the app makes no external network requests, collects no personal data beyond Reddit user ids and results, posts comments as the player only after the player taps Share, and sets flair only after the player accepts the flair prompt. It does not set `hideUserFromContext`. Removing a user's stored data when the account is deleted is built (`deleteUser`) but not connected, because Devvit Web 0.15.6 delivers no account-deletion event to apps (see `docs/ARCHITECTURE.md`).
- **Theme:** an original mid-century railway signal-box panel look (see `DESIGN.md`). There is no Reddit, Snoo or karma imagery or wording in the game's art or copy.
- **Determinism:** one engine module is shared by the client and the server, and it uses no randomness or time.

## 6. Non-goals

- A puzzle generator, solver, or a check for the exact minimum or a unique solution. Par always comes from our own solution.
- Time-based scoring, timers, speed leaderboards or solve-time percentiles.
- A Delay part, a third colour, or a "zero-waste" or leak score.
- A straight-wire part.
- Undo and redo beyond remove and Clear.
- Global or cross-subreddit leaderboards and friend lists.
- Link sharing through the share sheet. Sharing is a comment, or text the player copies.
- A nightly batch job to clear stale flair.
- In M1: the daily auto-post, streaks, flair, share, stats, reveal, sound, logged-out polish and more than 5 puzzles.
- The level studio, unless M1 and M2 are both done with time left.

## 7. Open questions

Items marked "Decided" are settled and kept here so the reasoning is not lost. The rest are still open.

1. **Parts kit.** Decided: Bend is the only wire, with no straight wire. Empty cells already carry pulses straight on, so a straight piece could never change an outcome. The project owner confirmed the kit.
2. **Leaks.** Decided: leaks never fail a run. They are only shown. Requiring every pulse to land would bring back the zero-waste rule we cut.
3. **Colours.** Decided: two colours, Amber with a circle and Cyan with a square. With two colours the Inverter has one obvious meaning.
4. **Shorts.** Decided: shorts are judged per cell over the whole run, not by when pulses arrive. Only Empty and part cells can short, and only pulses the cell accepts count (section 2.5, AC-103).
5. **Orientations.** Decided: a Splitter has one input and two perpendicular outputs, and the Bridge and Inverter do not rotate.
6. **Drag.** Decided: drag is in M1, alongside tap, long-press, right-click and keyboard. A press becomes a drag after 8 px of movement, and a long-press is 450 ms (AC-104 to AC-109).
7. **Day boundary.** Decided: the day changes at 00:00 UTC. This is one global puzzle per day, so in India the new puzzle arrives at 05:30 IST.
8. **On-day timing.** Decided: an on-day solve is judged by the server time at which the save is received (AC-79). A save retried after midnight counts as an archive solve.
9. **Flair.** Decided: after the player's first on-day solve, the end card shows a one-tap prompt that notes, in neutral style, when it would replace existing flair (AC-117). The choice is stored per user and can be changed from the end card, and turning flair off restores the previous flair text (AC-80, AC-111, AC-112). We accept one trade-off: flair can still show an old streak after a missed day, until the player's next solve.
10. **Puzzle count.** Decided: 5 puzzles for M1, and 21 for M2 (#1 to #21, 2026-12-08 to 2026-12-28), all hand-made with the dev-only authoring page (AC-110).
11. **Out of puzzles.** Decided: when the library runs out, no post is made and an error is logged (AC-70). Cycling would quietly reuse content.
12. **Reveal gate.** Decided: Reveal is available after the first run, and this is enforced in the client only (AC-89).
13. **Sound.** Decided: sound is on by default after the first interaction, with a mute setting saved on the device.
14. **Stats threshold.** Decided: "% hit Par" shows from 5 solvers, and "Early solver" shows below that (AC-87).
15. **Platform behaviour still to confirm on a public subreddit (open).**
    - Does logged-out play work? AC-63 and AC-64 depend on it.
    - Does a consent dialog appear before a player comments? The fallback in AC-84 covers both outcomes.
    - Which call clears a player's flair? AC-112 needs it when there is no previous flair text.
16. **"#N" outside the game view.** Decided: Reddit-facing text keeps "SignalCraft #N": the share comment (AC-82) and the daily post title (AC-68). In-game copy uses "No. N" (AC-19, AC-73). The project owner made this call because the share comment and post title are Reddit text rather than game UI.
17. **Splash streak and logged-out wording.** Decided: the splash shows the player's streak even when it is 0 (AC-113). The project owner made this call. The exact logged-out message and look are set in the design, not here (AC-114).
