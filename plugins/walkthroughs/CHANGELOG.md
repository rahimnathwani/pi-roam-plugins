# Changelog

## [0.3.1]

### Fixed

- A diagram whose block isn't marked `mermaid` is refused, and the agent told how to mark it: the slide showed its source.
- The opening knows what Pi Roam is, and no longer takes it for a note-taking app.

## [0.3.0]

### Added

- Drawings: agents draw what one can see, such as a candle cut open, and the player writes the names of its parts beside
  it as the voice comes to them. Arrows show what moves.
- When you have seen the opening and the agent has nothing to show yet, two more slides at a time keep you company.

### Changed

- The request for the opening is sent again when it isn't answered within a second and a half, and the first answer
  counts.
- While you are about to run out of slides, the agent doesn't think at all where the model allows that: some think as long
  at "low" as at "high".
- Agents are told what the opening says, so they don't read it first or repeat it, and that every slide has to say
  something new.
- The opening makes no guesses about a particular program or project, and gives no dates or figures.

### Fixed

- `#the-persons-page` points at "the person's page".

## [0.2.0]

### Added

- A walkthrough begins with your request: its title is shown and said at once, a short opening follows, and the agent
  writes the rest while you watch. On a phone it comes to the front.
- Diagrams appear part by part as the voice explains them, larger than in the chat, with the current part filled.

### Changed

- Agents are told how many seconds are left to watch before each step, and think less while that is short.
- Agents have to show a picture at least on every third slide.
- A walkthrough made in the last minute plays without a press, where the browser allows sound.
- A link in a narration that points at nothing no longer refuses the slide: its words are said, and the agent is told.

## [0.1.0]

### Added

- Walkthroughs that agents write slide by slide, with Markdown, diagrams, diffs and lines of files.
- A voice on Pi's own server, in six variants, that says code, numbers and units as people do.
- A player that points at what is said, marks the current word, and goes on as new slides come.
- Questions to the session's agent about the slide that is shown.
