# react-shell port: owner's bug backlog (31 Dec 2026, after a 20-min live trial)

Not fixed yet. All further work happens only in an isolated setup; never on his live session.

1. **Touch-drag scrolling**: scroll views must be draggable by touch like Quickshell's Flickables.
2. **Super+W then a key**: the workstation launcher popup doesn't catch the key pressed after Super+W.
3. **Live timeline changes**: external writes to the timeline (blocks and waste_tags, e.g. `timeline.mjs tag-waste`)
   were not picked up live. 66e9531 paints waste_tags as Waste blocks (Quickshell never drew them); confirm that
   external block edits also show up within ~2 s, with a model test (tear) for "external write → visible within N s".
