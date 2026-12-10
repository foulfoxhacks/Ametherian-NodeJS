function* flattenFeeds(feeds) {
  if (!feeds || typeof feeds[Symbol.iterator] !== "function") throw new TypeError("feeds must be iterable");
  for (const feed of feeds) {
    if (!feed || typeof feed[Symbol.iterator] !== "function") throw new TypeError("each feed must be iterable");
    yield* feed;
  }
}

export function normalizeFeed(items, {
  maxItems = 1000,
  maxScannedItems = 10000,
  maxUrlLength = 2048,
  invalidDates = "reject"
} = {}) {
  if (invalidDates !== "reject" && invalidDates !== "skip") {
    throw new TypeError('invalidDates must be "reject" or "skip"');
  }
  if (!Number.isSafeInteger(maxItems) || maxItems < 1 ||
      !Number.isSafeInteger(maxScannedItems) || maxScannedItems < 1 ||
      !Number.isSafeInteger(maxUrlLength) || maxUrlLength < 1) {
    throw new RangeError("invalid feed bounds");
  }
  if (!items || typeof items[Symbol.iterator] !== "function") throw new TypeError("items must be iterable");

  const seen = new Set();
  const output = [];
  let scanned = 0;
  for (const item of items) {
    if (output.length >= maxItems) break;
    if (++scanned > maxScannedItems) throw new RangeError("feed scan limit exceeded");
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;

    const rawUrl = item.url ?? item.link;
    let url;
    if (rawUrl !== undefined && rawUrl !== null) {
      if (typeof rawUrl !== "string" || rawUrl.length > maxUrlLength) continue;
      let parsed;
      try { parsed = new URL(rawUrl); } catch { continue; }
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) continue;
      url = parsed.href;
    }

    const rawId = item.id ?? item.guid ?? url ?? "";
    const id = typeof rawId === "string" ? rawId : String(rawId);
    if (!id || id.length > 512 || seen.has(id)) continue;

    const rawDate = item.date ?? item.published ?? item.updated;
    let date;
    if (rawDate != null) {
      const time = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
      if (!Number.isFinite(time)) {
        if (invalidDates === "skip") continue;
        throw new RangeError("feed item has an invalid date: " + id.slice(0, 80));
      }
      date = new Date(time).toISOString();
    }
    seen.add(id);
    output.push(Object.freeze({
      id,
      title: String(item.title ?? "Untitled").slice(0, 500),
      ...(url ? { url } : {}),
      ...(date ? { date } : {}),
      ...(item.summary ? { summary: String(item.summary).slice(0, 5000) } : {})
    }));
  }

  output.sort((a, b) => {
    const aTime = a.date ? Date.parse(a.date) : Number.NEGATIVE_INFINITY;
    const bTime = b.date ? Date.parse(b.date) : Number.NEGATIVE_INFINITY;
    return bTime - aTime;
  });
  return Object.freeze(output);
}

export function mergeFeeds(feeds, options) {
  return normalizeFeed(flattenFeeds(feeds), options);
}
