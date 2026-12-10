# minimal-bar

A top bar with Hyprland workspaces, a clock and the volume, in one file: [src/bar.tsx](src/bar.tsx).

```sh
# from the repository root; no install is needed beyond the root one
bun run build:native
bun run examples/minimal-bar/src/bar.tsx
```

- Click a workspace to switch. The pill slides with a spring, without re-rendering React.
- Click the volume to mute. Scroll over it to change it by 5%.
- Without Hyprland or PipeWire the hooks show demo data. `REACT_SHELL_MODE=mock` forces that.

See [docs/api-guide.md](../../docs/api-guide.md).
