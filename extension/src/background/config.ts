// extension/src/background/config.ts
// Operator-account configuration. v1 hardcodes the @_sasaki.rin asset;
// v2 will read these from chrome.storage so the popup can switch accounts
// without rebuilding the extension.

export const BUSINESS_ID = "2345105089329389";
export const ASSET_ID = "1073328389201381";

const BASE = "https://business.facebook.com/latest";
const ID_QUERY = `business_id=${BUSINESS_ID}&asset_id=${ASSET_ID}`;

export const URLS = {
  home: `${BASE}/home?nav_ref=bm_home_redirect&${ID_QUERY}`,
  inboxAll: `${BASE}/inbox/all/?${ID_QUERY}`,
  // Comments inbox keys assets before business in the canonical URL Meta
  // generates; preserved here so a referer string match would line up.
  inboxInstagramComments: `${BASE}/inbox/instagram?asset_id=${ASSET_ID}&business_id=${BUSINESS_ID}`,
} as const;
