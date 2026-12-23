// timeline/painter.js and common/duration.js, shared with the QML as-is.
import { shellPath } from './env.ts';
import { loadQmlJs } from './qmljs.ts';
export const Painter = loadQmlJs<any>(`${shellPath}/modules/infoBar/timeline/painter.js`);
export const Duration = loadQmlJs<any>(`${shellPath}/modules/common/duration.js`);
