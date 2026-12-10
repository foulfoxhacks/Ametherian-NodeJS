export declare function inspectMedia(input: { bytes: Uint8Array; mimeType: string; maxBytes?: number }): Readonly<{ size: number; mimeType: string }>;

export type MediaStep = (value: unknown, context: { signal?: AbortSignal }) => unknown | Promise<unknown>;

export interface MediaPipeline {
  add(name: string, fn: MediaStep): MediaPipeline;
  run(input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>;
}

export declare function createMediaPipeline(): MediaPipeline;
