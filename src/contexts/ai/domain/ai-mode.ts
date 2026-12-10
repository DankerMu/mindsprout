export type AiMode = 'generate' | 'grow' | 'chat' | 'summary' | 'import';

export type GrowAction = 'expand' | 'reframe' | 'condense' | 'examples';

// Map scope imports under the primary root and may set the title; node scope under one node.
export type ImportScope = 'map' | 'node';
