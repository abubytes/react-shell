# Isolated behaviour rig: plan

Quickshell (**ref**) and react-shell (**cand**) side by side, away from the live session,
driven by the same raw input and compared step by step with tear.
Measured on qayyim, 31 Dec 2026, 15:55 to 16:00. Nothing here is built yet.

## Decision

| | while he is at the desk | he is away and says so |
|---|---|---|
| shell pairs up at once | **1** | **1**; 2 only after gates G1 and G2 (below) |
| tear workers driving a pair | **1 per pair** (`--jobs 1`) | 1 per pair |
| agents in total | **2**: one drives the rig, one fixes code | 2 |
| heavy jobs at once (rig, `bun test`, `tsc`, native build) | **1**, behind one lock | 1 |

**Do not start the build's long runs until G1 passes.** Today the port spins on about
3 cores while idle in the sandbox, so even one pair breaks the load target.

## 1. What was measured

One pair, lane `plan`, nice 19, pinned to threads 12-15, up for about 100 s, then removed.

**Machine:** Ryzen 7 5800H, 8 cores / **16 threads**, 58 GB RAM (39 GB available).
The AMD iGPU (4 GB VRAM) renders his live desktop *and* the harness. The RTX 3050 is idle.

| | machine before | pair, idle | pair, driven |
|---|---|---|---|
| CPU threads busy, whole machine | 2.5 | 8.2 | 8.3 |
| the pair itself, cores | - | **3.15** | **3.80** |
| of which the port (`bun`) | - | **3.11** | **3.56** |
| of which Quickshell (`qs`) | - | 0.003 | 0.13 |
| each nested Hyprland | - | < 0.001 | 0.02 |
| RAM (cgroup; peak 1.2 GB) | - | 1.0 GB | 1.1 GB |
| VRAM in use, whole iGPU | 2.58 GB | 3.61 GB | 3.15 GB |
| iGPU busy | 20 % | 26 % | 25 % |

Load average went from about 4 to 8.8, and reached 10.5 just after. His session alone sat at 4 to 5.6.

| operation | time |
|---|---|
| start one side until ready | 3.4 s (port), 5.5 s (Quickshell) |
| one IPC call through `hc-hypr.sh` | 63-82 ms (port), 120-135 ms (Quickshell) |
| full-desktop PNG grab | 675-733 ms |
| one-monitor PPM grab | 81-118 ms |

### Findings that change the design

1. **CPU quotas do nothing on this machine.** The `scx_lavd` scheduler is loaded and
   ignores `cpu.max` (its `--enable-cpu-bw` option is off and "highly experimental"). One busy thread under `CPUQuota=30%` used 97 % of a core, with zero
   throttling. The measurement pair, capped at 200 %, took 380 %. **CPU affinity is the
   only cap that was seen to hold.** `AllowedCPUs=` will not work either: the `cpuset`
   controller is not delegated to user units. `CPUAffinity=` does.
2. **The port spins.** About 3 of its 4 allowed threads, at idle, about 75 % of it kernel time.
   `hc-behaviour.md` recorded 1.6 % of one core for an idle production port. The cause is
   not known; this run was dry-run mode, four threads, and a later commit. Several lanes
   doing this at once would go a long way to explain load 33, but that is not proven.
3. **VRAM is tighter than RAM.** A pair added 0.6 to 1.1 GB, with 1.5 GB free. (Whole-GPU
   readings, so his own apps add noise.) RAM would allow 12 pairs; VRAM allows one.
4. **Why tear was slow.** Each IPC call started bash, bwrap and `qs`/`bun`. `ipc-mix` reads
   five statuses on both shells every step and does about 11 reset calls per trial. From
   the timings above that is roughly 11 s per 12-step trial on a quiet machine, more at load 33.
5. **Why it missed the bugs.** Those tests only made IPC calls: no keys, no drags. `behav.sh`
   did press Super+W, but only checked that *the screen changed*, never the next key.

## 2. The three known bugs

| bug | status | cause |
|---|---|---|
| Super+W, then a key | **reproduced in the sandbox**: Quickshell types and filters; the port's frame is byte-identical before and after the key. Esc does not close it either | likely: QML uses `OnDemand` + `HyprlandFocusGrab`; the port sets `on_demand` only, and no package implements `hyprland_focus_grab_v1` |
| scroll views do not drag | read in code, not run | `packages/core/src/input.ts` moves a ScrollView only on wheel events; there is no press-and-drag path. 14 port files use `<ScrollView>`, so fix it once in core |
| external timeline writes not live | not run | open. Both shells read `state/runtime/timeline.json`; find out who re-projects it after a `timeline.db` write on each side |

Also seen: after Super+W the port maps a `workstationLauncher` layer on two monitors, Quickshell on one.

## 3. Isolation

Keep what `scripts/hc/hc-hypr.sh` already does. It worked: per side, a private
`kwin_wayland --virtual` hosting his Hyprland fork with a scratch copy of his config, inside
bwrap with its own pid and network namespaces, `/tmp`, `/run/user`, D-Bus and `/dev` (no
`/dev/snd`, `/dev/input`, `/dev/uinput`). His config needs Hyprland's binds, global shortcuts
and focus grab, so sway, cage and weston (all installed) are not substitutes.

**Close these gaps first** (found by reading the script):

| gap | change |
|---|---|
| `--dev-bind / /` leaves his real home and repos writable from the sandbox | `--ro-bind / /`; writable: only the instance dir. Hide `~/code/obsessive-rice/state` with a tmpfs |
| `client()` (IPC, grabs, input) runs outside the network namespace, with the real `/dev` and his environment | run one long-lived helper *inside* the sandbox (below); start it with `env -i` |
| his real `rice.env` is copied into every instance | generate it from an allowlist of keys; no tokens |
| `taskset` inside the script can move work off the unit's CPUs | take `HC_CPUS` from the rig launcher only; refuse to start outside `rstest.slice` |

**Audio:** no PipeWire at all by default; there is no socket to find. Volume tests (P20) need a
private `pipewire` with one null sink inside the same sandbox. That is a later step and its cost is unmeasured.

**Input:** `virtual-input` on the nested socket only. Never `ydotool`/uinput: those reach the live session.
It has no touch device, so drags are left-button drags, which Qt's Flickable also follows. Real
`wl_touch` stays **untested** until the nested compositor can inject it.

**Isolation self-test, run at every start; any failure aborts:** no live Wayland, Hyprland,
PipeWire or D-Bus socket reachable; `/dev/snd`, `/dev/input` and `/dev/uinput` absent; no network; a write to
`~/code/obsessive-rice` fails; every process has the expected affinity.

## 4. Caps

```sh
systemd-run --user --collect --unit=rs-rig --slice=rstest.slice \
  -p CPUAffinity="14 15" -p Nice=19 -p IOSchedulingClass=idle \
  -p MemoryHigh=3G -p MemoryMax=4G -p MemorySwapMax=0 -p TasksMax=700 \
  -p KillMode=control-group -p RuntimeMaxSec=30min \
  -E HC_CPUS=14,15 -E HC_LANE=rig scripts/rig/run.sh
```

- Threads 14 and 15 are **one physical core**. The other seven stay his. This is the real cap.
- A second pair, if ever allowed, gets `12 13`.
- `CPUQuota`/`CPUWeight` are left out so nobody trusts them. Do not change his scheduler.
- A pair peaked at 1.2 GB; 4 GB is headroom, and catches a leak.
- `KillMode=control-group` stops every leftover when the unit ends.

**Governor** (in the runner, before each trial, and every 2 s during one):

| condition | action |
|---|---|
| load(1 min) > 5 before a trial | wait, do not start |
| load > 6 for 10 s, or available RAM < 26 GB, or free VRAM < 400 MB | finish the step, void the trial, pause |
| load > 8, or available RAM < 24 GB | stop the unit |

**His session alone can pass 6.** Two minutes after the measurement pair was gone, load was 12 (captions,
browser, audio) with only about 27 % of the CPU busy. The rig then simply waits, so some hours will give few
trials. Report time spent waiting; do not raise the limit without asking him.

Affinity limits CPU use but **not load average**: spinning threads queued on two CPUs still
count. That is why G1 comes first. Audio cannot be checked without touching his PipeWire, so load and
`/proc/pressure/cpu` are only proxies; ask him to report any crackle.

### How the numbers follow

- **Load:** 6 minus his usual 4 to 5.6 leaves about 0.4 to 2. Quickshell plus two compositors cost
  0.17 core when driven. A healthy port should add a similar amount (**estimate**), giving about
  0.3 to 0.5 per pair. One fits. Two fit only when he is idle.
- **VRAM:** 1.5 GB free / up to 1.1 GB per pair = 1.
- **RAM:** (39 - 24) GB / 1.2 GB = 12. Not the limit.
- **Agents:** one Claude process averaged 0.2 core and 0.2 GB, before the commands it runs. Those commands
  are the danger, hence the single heavy-job lock. Two agents keep the lock useful without a queue.

### Gates

- **G1, no spin:** the port alone, pinned to 14,15, uses < 0.1 core over 20 s at idle. Compare
  dry-run on/off, commit 846a3b9 vs HEAD, and per-thread CPU to find it.
- **G2, second pair:** peak VRAM of one pair re-measured at boot, with > 1.5 GB still free. Otherwise try
  the idle NVIDIA node (`HEADLESS_RENDER_NODE`) or software rendering (`HEADLESS_SOFTWARE=1`). Neither has been measured.

## 5. The differential tear test

### Pieces (`scripts/rig/`, `apps/obsessive-rice/tear/`)

- **`rigd`**, one per side, inside the sandbox, alive for the whole run, one JSON-lines socket in the instance
  dir. It holds the virtual keyboard/pointer, the Hyprland sockets, the shell's IPC and a screencopy
  client. No process per action, no fixed settles.
- **`probe`**, one JSON shape from both shells. For Quickshell, a small `Probe.qml` IPC handler added to the
  **scratch copy** of the config (never his repo) that walks the item tree. For the port, the same
  walk over its scene graph, enabled by an env flag.
- **`pair.ts`**, a tear local host. `act` sends one action to both sides at the same time; `observe` returns both probes.

```ts
type Snap = Record<'ref' | 'cand', {
  layers: { ns: string; output: string }[];       // Hyprland
  keyboardFocus: string;                          // layer or window with the keyboard
  open: string[];                                 // popups
  input: { id: string; text: string } | null;     // focused text field
  selected: Record<string, string>;               // list -> current item id
  scroll: Record<string, number>;                 // view -> contentY
  timeline: { id: string; from: string; to: string; kind: string }[];
}>;
```

### Actions (small sets, so collisions are common)

| group | actions |
|---|---|
| bind | Super+W, Super+P, Super+V, Super+Y, Super+Alt+L, hold/release Ctrl+Alt |
| key | `a` `m` `1`, Space, Backspace, Enter, Esc, Up, Down, Tab; press, hold (repeat), release |
| pointer | hover, click, right-click, wheel, drag(view, dy, speed), click outside, leave the surface mid-drag |
| external | timeline block add/move/delete, `tag-waste`, plate task add/done, notification, workspace switch, atomic replace of a state file |
| timing | next action after 0, 30 or 300 ms, so that a key can arrive while a popup is still opening |

The model holds only what the shells cannot say: which keys are down and which external writes were
made. **Quickshell is the oracle**: no re-implemented rules. Deliberate differences go in one reviewed
allowlist, each with a reason.

### Comparing

1. **State:** the probes must match once both sides are quiet (two equal probes 50 ms apart), 2 s at most.
2. **Response time:** the port must settle within Quickshell's time + 150 ms (start value, tune it with the control below).
3. **External writes:** visible on both within 2 s, on the monotonic clock. The shells' wall clock is frozen.
4. **Pixels:** only on a failure and every 20th trial, one-monitor PPM. SSIM stays with the hill-climb.

Scroll offsets: +/- 2 px while dragging, +/- 8 px after a flick.

### Fast and trustworthy

- **Soft reset** between trials: release all keys, close popups, restore state files, check the probe equals the
  boot probe. Restart a shell only if that fails, and every 50 trials.
- **Target:** < 300 ms per step and < 6 s per 15-step trial, about 600 trials/hour on one pair. An **estimate** to
  check in step 4 below, not a promise.
- **Control run:** Quickshell against Quickshell, 100 trials. Every difference there is rig noise; fix or tolerate it
  before blaming the port.
- **Planted bugs:** drop key events, ignore drags, skip one file reload. Each must be caught.
- A failure counts only if its token replays 3 out of 3. Otherwise it is listed as flaky, not dropped.
- **Wide first, then deep:** all 20 properties as short scripted cases (minutes), then random sequences.

## 6. First 20 properties

Every one means "the port does what Quickshell does".

| # | property | group |
|---|---|---|
| P1 | **Super+W, then a letter: it lands in the search field and filters the list** | known bug |
| P2 | **Press-drag in a scroll view moves the content with the pointer; release flicks and settles** | known bug |
| P3 | **An external block edit or `tag-waste` shows up within 2 s with no input** | known bug |
| P4 | Esc closes whichever popup is open, and keyboard focus returns to where it was | keyboard |
| P5 | A key sent 0-30 ms after the open bind is not lost and does not leak to the window below | keyboard |
| P6 | Up/Down/Enter pick and activate the same row, including at both ends of the list | keyboard |
| P7 | Typing, Backspace and held-key repeat give the same text in launcher, clipboard and plate field | keyboard |
| P8 | Pressing the bind again toggles the popup; reopening starts with an empty query | keyboard |
| P9 | Opening popup B while A is open leaves the same set open, with the same one focused | keyboard |
| P10 | Holding Ctrl+Alt shows Limbo; any release order hides it; no modifier stays stuck | keyboard |
| P11 | With nothing open, keys reach the focused window and never the shell | keyboard |
| P12 | A drag that starts on a button or row scrolls and does not click; a small jitter still clicks | pointer |
| P13 | A drag past either end stops at the bound; leaving the surface mid-drag ends it the same way | pointer |
| P14 | The wheel moves the same distance per notch, and does not scroll the view behind | pointer |
| P15 | Click outside closes the popup, and the click does or does not reach what is below, alike | pointer |
| P16 | Hover popups open, switch and close on the same targets; none stays after the pointer leaves | pointer |
| P17 | Popups open on the same monitor, with the same set of layers, whichever output has focus | pointer |
| P18 | Task add/done and plate edits appear in both within 2 s, including while a popup is open | data |
| P19 | Atomic file replace, a burst of 10 writes, and a half-written file end in the same final state | data |
| P20 | Notification, workspace switch and volume change give the same toast, bar and OSD response | data |

## 7. Rollout for the lead thread

One rig, one lock (`flock ~/.cache/rs-hc/rig.lock`) around every heavy job. Quickshell stays live throughout.

1. **G1:** find and fix the port's idle spin. Nothing else runs until it passes.
2. **Launcher and isolation:** caps, governor, gap fixes, self-test. *Done when* the self-test passes, and
   breaking each guard on purpose makes it fail.
3. **`rigd` and `probe`** on both sides. *Done when* P1 to P3 fail on the port and pass on Quickshell, by script.
4. **Tear host:** control run, planted bugs, measured trial time. *Done when* the control is clean and all plants are caught.
5. **Fix the three bugs**, each with its shrunk token pinned: focus grab, then drag in core, then timeline.
6. **P4 to P20**, scripted first, then random, in runs of at most 30 minutes.
7. **Switch-over:** 0 unexplained differences in P1 to P20, 1,000 random trials clean across at least 5 seeds, and a
   2-hour idle soak (CPU and memory flat). Then **he** decides when to try it live. No agent switches it.

Reuse from `hc/tear` (WIP commit 37f85ab): the `ipc-mix` and `limbo-ipc` action lists, moved onto `rigd`. Its
`shells.ts` process-per-call layer is replaced.

### Reporting

- `docs/tear-report.md`, regenerated per run: P1 to P20 with **pass / fail / flaky / not run**, trials, seeds, commit,
  trial time, peak load and voided trials. "Not run" is never shown as a pass.
- Each failure: the shrunk steps in plain words ("Super+W, `m` -> Quickshell: field `m`; port: empty"), the
  replay command, and both frames, in `~/.cache/rs-hc/rig/failures/<property>/`.
- To him: one short message per finished step: what now matches, what still does not. No raw logs.

## Not verified

- The cause of the port's spin, and a healthy port's CPU cost when driven.
- VRAM on a quiet GPU, and the NVIDIA and software renderers.
- Real touch events, private PipeWire, and trial speed with `rigd`.
- Whether load caused the earlier audio dropouts. It fits, but was not tested.
