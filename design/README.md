# Course site design

`prototype/index.html` is a clickable prototype of the full course website: home, course, sample week, projects, Claude track, student record and mentor seat. Open it in a browser. It is separate from `site/`, isn't deployed, and its form sends nothing.

"Nirmaan" is a placeholder name.

`game/index.html` is a playable first mission for a game version of the course. It teaches complete beginners the agent loop, tool results and `max_tokens`. The code puzzles run on a small built-in simulator, not real Python or a live model. The last screen creates a test report that the player can copy.

`game/episode-1.html` is episode one, for week 0. Players write and run real Python in the browser through Skulpt 1.2.0 (MIT), which loads from jsDelivr. `game/shared/engine.js` holds the parts every episode can use: the map, walking, dialogue, Python editor, saving and test report. `game/shared/episode-1.js` holds this episode's map, story and jobs.
