export type FeedInput = Record<string, unknown>;
export type NormalizedFeedItem = Readonly<{
  id: string;
  title: string;
  url?: string;
  date?: string;
  summary?: string;
}>;
export type FeedOptions = {
  maxItems?: number;
  maxScannedItems?: number;
  maxUrlLength?: number;
};
export declare function normalizeFeed(items: Iterable<FeedInput>, options?: FeedOptions): ReadonlyArray<NormalizedFeedItem>;
export declare function mergeFeeds(feeds: Iterable<Iterable<FeedInput>>, options?: FeedOptions): ReturnType<typeof normalizeFeed>;
