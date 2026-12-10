import { createRoot } from 'react-dom/client';
import { ShellServicesProvider } from '@react-shell/services';
import { mockServices } from '../web/mock-services.ts';
import { WebPreview } from '../web/WebPreview.tsx';

createRoot(document.getElementById('root')!).render(
  <ShellServicesProvider mode="mock" services={mockServices}>
    <WebPreview />
  </ShellServicesProvider>,
);
