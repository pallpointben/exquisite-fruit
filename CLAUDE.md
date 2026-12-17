# Exquisite Fruit

See `SPEC.md` for game rules and technical design.

## Visual design

The project owner makes all visual design and style choices. Do not add design
opinions: no CSS, colors, fonts, layout styling, animations, icons, imagery,
copywriting flourishes, or UI/animation libraries unless explicitly asked.
Build UI as plain, unstyled semantic HTML. When a design decision is needed to
proceed, ask rather than choose.

Exception: the local-only admin view (`packages/web/admin.html`,
`packages/web/src/admin/`) is a developer tool. Styling and UX choices there
are Claude's to make freely; aim for a good debugging experience. Keep its
styles scoped to the admin entry so they never reach the game UI.
