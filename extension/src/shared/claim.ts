// extension/src/shared/claim.ts
// Read/write the #personae-claim=<sender> URL fragment that lets a worker
// tab's content script identify which thread it should click + scrape.

export const CLAIM_PARAM = "personae-claim";
const CLAIM_RE = /(?:^|[#&])personae-claim=([^&]+)/;

/** Pull the claimed sender out of a hash string or a full URL. Returns null
 *  if no claim is present or decoding fails. */
export function readClaim(urlOrHash: string): string | null {
  const m = CLAIM_RE.exec(urlOrHash);
  if (m === null || m[1] === undefined) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Append (or extend) a personae-claim fragment on a base URL. Picks `#`
 *  when the URL has no fragment yet, otherwise `&`. */
export function writeClaim(baseUrl: string, sender: string): string {
  const sep = baseUrl.includes("#") ? "&" : "#";
  return `${baseUrl}${sep}${CLAIM_PARAM}=${encodeURIComponent(sender)}`;
}
