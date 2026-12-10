// Preload for the smoke test: `@react-shell/core` becomes the DOM primitives.
import * as web from '../../../../packages/web/src/index.ts';

Bun.plugin({
  name: 'core-as-web',
  setup(build) {
    build.module('@react-shell/core', () => ({ exports: { ...web }, loader: 'object' }));
  },
});
