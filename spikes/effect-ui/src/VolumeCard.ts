// One component for both targets: plain Effect UI and Effect UI Kit, with the
// volume coming from packages/services. Nothing in here knows about react-shell's
// renderer or the DOM.
import { Command, Subscription, UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Button, Progress, Switch } from '@effect/ui-kit';
import { Effect, Layer, Schema, Stream } from 'effect';
import { Audio, changes } from './services.ts';

export const VolumeMessage = UiSchema.TaggedEnum({
  GotAudio: { volume: Schema.Number, muted: Schema.Boolean, sinkName: Schema.String },
  ClickedStep: { delta: Schema.Number },
  ToggledMute: {},
  TypedNote: { value: Schema.String },
  CompletedAction: {},
});

class StepVolume extends Command.Service<StepVolume>()('shell/StepVolume', {
  args: { delta: Schema.Number },
  success: VolumeMessage,
}) {}

class ToggleMute extends Command.Service<ToggleMute>()('shell/ToggleMute', { success: VolumeMessage }) {}

const audioFeed = Subscription.make(
  'audio',
  Stream.unwrap(Effect.map(Audio, (audio) => changes(audio.store))).pipe(
    Stream.map(({ volume, muted, sinkName }) => VolumeMessage.GotAudio({ volume, muted, sinkName })),
  ),
);

const stepClass =
  'w-9 h-9 rounded-full bg-zinc-800 text-zinc-100 text-lg hover:bg-zinc-700 active:bg-sky-600 data-[disabled]:opacity-40';

export const VolumeCard = Html.component({
  name: 'VolumeCard',
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ volume: Schema.Number, muted: Schema.Boolean, sinkName: Schema.String, note: Schema.String }),
  message: VolumeMessage,
}).make({
  init: () => ({ volume: 0, muted: false, sinkName: '', note: '' }),
  update: {
    GotAudio: ($, audio) => $.evolve({ volume: () => audio.volume, muted: () => audio.muted, sinkName: () => audio.sinkName }),
    ClickedStep: ($, { delta }) => $.run(StepVolume.make({ delta })),
    ToggledMute: ($) => $.run(ToggleMute.make()),
    TypedNote: ($, { value }) => $.evolve({ note: () => value }),
    CompletedAction: ($) => $.model,
  },
  subscriptions: () => [audioFeed],
  view: (h, model) =>
    h.div.class('flex flex-col gap-4 p-5 rounded-2xl bg-zinc-900 border border-zinc-700 text-zinc-100 w-[360px]').children(
      h.div.class('flex flex-row items-center justify-between').children(
        h.div.class('flex flex-col').children(
          h.span.class('text-base font-semibold').children(h.props.title),
          h.span.class('text-xs text-zinc-400').children(model.sinkName),
        ),
        Switch(h, {
          props: { checked: !model.muted },
          onToggle: () => VolumeMessage.ToggledMute(),
          view: (parts) =>
            parts
              .root(h.button.attr('aria-label', 'Sound').class('w-11 h-6 p-0.5 rounded-full justify-start bg-zinc-700 data-[checked]:bg-sky-500 data-[checked]:justify-end'))
              .children(parts.thumb(h.span.class('w-5 h-5 rounded-full bg-white'))),
        }),
      ),
      Progress(h, {
        props: { value: model.volume },
        view: (p) =>
          p.root(h.div.class('flex flex-col gap-2')).children(
            h.div.class('flex flex-row justify-between text-sm').children(
              p.label(h.span).children(model.muted ? 'Muted' : 'Volume'),
              p.value(h.span.class('text-zinc-400')),
            ),
            p.track(h.div.class('h-2 rounded-full bg-zinc-700 overflow-hidden')).children(
              p.indicator(h.div.class('h-full rounded-full bg-sky-400 data-[complete]:bg-emerald-400')),
            ),
          ),
      }),
      h.div.class('flex flex-row items-center gap-3').children(
        Button(h, { props: { disabled: model.volume <= 0 }, onPress: VolumeMessage.ClickedStep({ delta: -5 }) })
          .attr('aria-label', 'Quieter').class(stepClass).children('−'),
        Button(h, { props: { disabled: model.volume >= 100 }, onPress: VolumeMessage.ClickedStep({ delta: 5 }) })
          .attr('aria-label', 'Louder').class(stepClass).children('+'),
        h.input.attr('placeholder', 'Type a note').attr('aria-label', 'Note').value(model.note)
          .class('flex-1 h-9 px-3 rounded-lg bg-zinc-800 border border-zinc-700 focus:border-sky-400 text-sm text-zinc-100')
          .on('input', ({ value }) => VolumeMessage.TypedNote({ value: value.slice(0, 12) })),
      ),
    ),
});

/** The card's Commands and Subscription over whatever `Audio` is provided. */
export const VolumeCardLive = Layer.mergeAll(
  StepVolume.toLayer(Effect.map(Audio, (audio) => ({ delta }) =>
    Effect.sync(() => { audio.stepVolume(delta); return VolumeMessage.CompletedAction(); }))),
  ToggleMute.toLayer(Effect.map(Audio, (audio) => () =>
    Effect.sync(() => { audio.toggleMute(); return VolumeMessage.CompletedAction(); }))),
);
