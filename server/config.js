// Runtime configuration, set by the entry point (Node: env vars, Cloudflare: Worker vars).
export const config = {
  demo: false,          // public demo: fictional brands, settings read-only, demo banner
  profile: 'pitch',     // seed profile: pitch (Rituals/bol/VVV) | public (fictional brands)
  brandScanAllowPrivate: false, // tests only: let the website import reach localhost
};
export function setConfig(c) { Object.assign(config, c); }
