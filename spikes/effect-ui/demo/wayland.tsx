// bun run demo/wayland.tsx: the Effect UI card on a real layer-shell surface.
import { Layer } from 'effect';
import { renderShell, Shell, Surface } from '../../../packages/core/src/index.ts';
import { createAudioService } from '../../../packages/services/src/audio.ts';
import { EffectView } from '../src/EffectView.native.tsx';
import { Audio } from '../src/services.ts';
import { VolumeCard, VolumeCardLive } from '../src/VolumeCard.ts';

const layer = VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio, createAudioService({ mode: 'mock' }))));
renderShell(
  <Shell>
    <Surface layer="overlay" anchor={['top', 'right']} margin={{ top: 60, right: 20 }} width={360} height={190} namespace="effect-ui-spike">
      <EffectView component={VolumeCard} props={{ title: 'Effect UI on Wayland' }} layer={layer} />
    </Surface>
  </Shell>,
);
