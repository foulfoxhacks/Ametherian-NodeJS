export declare function createSearchIndex(options?: {
  maxDocuments?: number;
  maxDocumentLength?: number;
  maxTotalCharacters?: number;
  maxQueryLength?: number;
  maxTokensPerDocument?: number;
  maxTotalTokens?: number;
}): {
  add(document: { id: string; text: string; title?: string }): void;
  remove(id: string): boolean;
  search(query: string, options?: { limit?: number }): ReadonlyArray<{ id: string; score: number }>;
  clear(): void;
};
