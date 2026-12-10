# Effect UI spike

Runs [Effect UI](https://ui.effect.website) components on react-shell's scene graph and, unchanged, in a browser.
Findings and the plan: [docs/research-effect-ui.md](../../docs/research-effect-ui.md).

An Effect UI component goes anywhere inside a react-shell surface:

```tsx
<Surface anchor={['top', 'right']}>
  <Text>React</Text>
  <EffectView component={VolumeCard} props={{ title }} layer={VolumeCardLive} />
</Surface>
```

It uses react-shell only through public entries: `@react-shell/core`, `core/scene`, `services/vanilla`, `style` and `web`.

Standalone on purpose: `packages/*` is a workspace glob, so a package.json there would rewrite the root lockfile.

    bun install                          # in this directory only
    bun test
    bun run demo/native.tsx <prefix>     # PNGs through Cairo, no compositor
    bun run demo/wayland.tsx             # a layer-shell surface (source scripts/hypr-env.sh first)
    demo/shot-web.sh <out.png>           # the same component in Chrome
    bun probe/gen.ts                     # extracts ui-kit's doc examples, then:
    bun probe/run.ts Accordion           #   mounts one
    bun probe/click.ts Accordion         #   and presses it
    bun probe/bench.ts
