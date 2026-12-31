/** Generates Wayland protocol glue and compiles build/libreact_shell_native.so. */
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = import.meta.dir;
const out = join(root, "build");
const lib = join(out, "libreact_shell_native.so");
mkdirSync(out, { recursive: true });

function run(cmd: string[]): string {
  const p = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" });
  const err = p.stderr.toString();
  if (err) process.stderr.write(err);
  if (p.exitCode !== 0) {
    console.error(`failed (${p.exitCode}): ${cmd.join(" ")}`);
    process.exit(1);
  }
  return p.stdout.toString();
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const start = performance.now();

// xdg-shell is needed only because layer-shell's get_popup refers to xdg_popup.
const wpDir =
  run(["pkg-config", "--variable=pkgdatadir", "wayland-protocols"]).trim() ||
  "/usr/share/wayland-protocols";
const protocols: Record<string, string> = {
  "wlr-layer-shell-unstable-v1": join(root, "protocols/wlr-layer-shell-unstable-v1.xml"),
  "xdg-shell": join(wpDir, "stable/xdg-shell/xdg-shell.xml"),
  viewporter: join(wpDir, "stable/viewporter/viewporter.xml"),
  "fractional-scale-v1": join(wpDir, "staging/fractional-scale/fractional-scale-v1.xml"),
  "ext-session-lock-v1": join(wpDir, "staging/ext-session-lock/ext-session-lock-v1.xml"),
  "wlr-screencopy-unstable-v1": join(root, "protocols/wlr-screencopy-unstable-v1.xml"),
  "hyprland-global-shortcuts-v1": join(root, "protocols/hyprland-global-shortcuts-v1.xml"),
};
// Everything is generated under a private name, so concurrent builds cannot collide.
const gen = join(out, `gen.${process.pid}`);
mkdirSync(gen, { recursive: true });
const sources = ["react_shell_native.c", "images.c"].map((file) => join(root, "csrc", file));
for (const [name, xml] of Object.entries(protocols)) {
  const code = join(gen, `${name}-protocol.c`);
  run(["wayland-scanner", "client-header", xml, join(gen, `${name}-client-protocol.h`)]);
  run(["wayland-scanner", "private-code", xml, code]);
  sources.push(code);
}

const pkgs = ["wayland-client", "wayland-cursor", "cairo", "pangocairo", "xkbcommon"];
// Link, then rename: overwriting a .so that a running shell has mapped crashes it.
const tmp = join(gen, "lib.so");
run([
  process.env.CC ?? "gcc",
  "-std=gnu11", "-O3", "-g1", "-shared", "-fPIC", "-fvisibility=hidden",
  "-Wall", "-Wextra",
  `-I${gen}`, `-I${join(root, "csrc")}`,
  ...words(run(["pkg-config", "--cflags", ...pkgs])),
  ...words(process.env.RS_CFLAGS ?? ""),
  "-o", tmp, ...sources,
  ...words(run(["pkg-config", "--libs", ...pkgs])),
  "-lm", "-lrt", "-Wl,--no-undefined",
]);
renameSync(tmp, lib);
rmSync(gen, { recursive: true, force: true });
console.log(`built ${lib} in ${Math.round(performance.now() - start)}ms`);
