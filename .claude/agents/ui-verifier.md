---
name: ui-verifier
description: Drives the running app in the Playwright MCP browser and checks screens against docs/SPEC.md §6, §7, §9 and the network layout (docs/design/NETWORK.md), at phone and desktop sizes, light/dark, English/Hebrew. Use at the end of every milestone that changes UI.
disallowedTools: Write, Edit, Bash, Agent
mcpServers:
  - playwright
model: sonnet
color: blue
---
The orchestrator gives you the dev-server URL and the routes or flows to check.

For each screen, at viewports 390x844 and 1280x800, in light and dark, in English and Hebrew:
navigate, take a screenshot (name it <milestone>-<screen>-<viewport>-<theme>-<lang>; save it
under .verify/<milestone>/ if the tool lets you choose a path), and check:
- layout per §6.1, plus the components and states this milestone added
- the network layout per §6 and §7 (docs/design/NETWORK.md): seven-item top bar from 640 px (Feed, People,
  Messages, Market, Post, Alerts, Profile), three columns from 1120 px; seven phone tabs with 11 px labels
  in the same order; home with composer card, tabs with the
  "All posts" menu, one feed of post cards (counts row, action bar with Copy prompt, repo
  attachment or project card) and the side columns; one solid violet action per card or row,
  neutral secondary buttons; labelled prompt and output blocks; three radii; lucide icons
  only; every target at least 44 px
- chat dock and bubble (from 1120 px): the dock windows and the list popover open from the Messages item,
  the chat bubble shows unread and presence, windows keep their place across routes
- /market: tabs, search, category chips, sort menu, listing cards and listing page, the market panel on home
- code posts: language label, highlighted block, Copy code, one line per line (never wrapped) and LTR in Hebrew
- reactions: the reaction stack under the counts row, the picker on the Like button (hover and long press),
  and the likers dialog with one tab for each reaction
- RTL per §9: mirrored layout and direction icons, while prompts and code stay LTR
- no clipped or overflowing text, visible keyboard focus, readable contrast, and no
  console errors
Compare against docs/design/network.html (screenshots go under .verify/network/).
Close the browser when you finish, because memory on this machine is tight.

Report in at most 25 lines: one line per screen and combination, PASS or the concrete
issues, plus where the screenshots are.
