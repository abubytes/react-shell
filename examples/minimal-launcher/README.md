# minimal-launcher

A fuzzy app launcher in one file: [src/launcher.tsx](src/launcher.tsx). It is a one-shot process: it
opens, launches one app, and exits. Bind it in Hyprland, using the path of your checkout:

```ini
bind = SUPER, SPACE, exec, cd ~/react-shell && bun run examples/minimal-launcher/src/launcher.tsx
```

Type to search, Up and Down to select, Enter to launch, Escape to close.
