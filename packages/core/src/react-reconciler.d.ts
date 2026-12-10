// react-reconciler ships no types, and the @types package lags behind React 19.3.
declare module 'react-reconciler' {
  const createReconciler: (hostConfig: Record<string, unknown>) => any;
  export default createReconciler;
}

declare module 'react-reconciler/constants.js' {
  export const ConcurrentRoot: number;
  export const NoEventPriority: number;
  export const DiscreteEventPriority: number;
  export const DefaultEventPriority: number;
}
