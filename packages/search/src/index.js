function tokenize(value, maxTokens) {
  const normalized = String(value ?? "").toLowerCase().normalize("NFKC");
  const frequencies = new Map();
  let count = 0;
  for (const match of normalized.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (++count > maxTokens) throw new RangeError("token limit exceeded");
    frequencies.set(match[0], (frequencies.get(match[0]) ?? 0) + 1);
  }
  return { frequencies, count };
}

export function createSearchIndex({
  maxDocuments = 10000,
  maxDocumentLength = 100000,
  maxTotalCharacters = 10000000,
  maxQueryLength = 1000,
  maxTokensPerDocument = 20000,
  maxTotalTokens = 500000
} = {}) {
  for (const n of [maxDocuments, maxDocumentLength, maxTotalCharacters, maxQueryLength, maxTokensPerDocument, maxTotalTokens]) {
    if (!Number.isSafeInteger(n) || n < 1) throw new RangeError("invalid search bounds");
  }
  const docs = new Map();
  let totalCharacters = 0;
  let totalTokens = 0;

  return Object.freeze({
    add(document) {
      if (!document || typeof document.id !== "string" || !document.id ||
          typeof document.text !== "string" ||
          (document.title !== undefined && typeof document.title !== "string")) {
        throw new TypeError("id and text required");
      }
      const title = document.title ?? "";
      const characters = title.length + document.text.length;
      if (characters > maxDocumentLength) throw new RangeError("document too large");
      const titleTerms = tokenize(title, maxTokensPerDocument);
      const bodyTerms = tokenize(document.text, maxTokensPerDocument - titleTerms.count);
      const tokens = titleTerms.count + bodyTerms.count;
      const previous = docs.get(document.id);
      const nextCharacters = totalCharacters - (previous?.characters ?? 0) + characters;
      const nextTokens = totalTokens - (previous?.tokens ?? 0) + tokens;
      if (!previous && docs.size >= maxDocuments) throw new RangeError("index full");
      if (nextCharacters > maxTotalCharacters) throw new RangeError("index character budget exceeded");
      if (nextTokens > maxTotalTokens) throw new RangeError("index token budget exceeded");
      docs.set(document.id, { title: titleTerms.frequencies, body: bodyTerms.frequencies, characters, tokens });
      totalCharacters = nextCharacters;
      totalTokens = nextTokens;
    },
    remove(id) {
      const document = docs.get(id);
      if (!document) return false;
      totalCharacters -= document.characters;
      totalTokens -= document.tokens;
      return docs.delete(id);
    },
    search(query, { limit = 20 } = {}) {
      if (typeof query !== "string" || query.length > maxQueryLength) throw new RangeError("query too large");
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError("invalid limit");
      const terms = tokenize(query, maxQueryLength).frequencies;
      const results = [];
      for (const [id, document] of docs) {
        let score = 0;
        for (const [term, queryCount] of terms) {
          score += queryCount * ((document.title.get(term) ?? 0) * 3 + (document.body.get(term) ?? 0));
        }
        if (score) results.push({ id, score });
      }
      results.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return Object.freeze(results.slice(0, limit).map(Object.freeze));
    },
    clear() {
      docs.clear();
      totalCharacters = 0;
      totalTokens = 0;
    }
  });
}
