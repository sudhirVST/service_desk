// Short code used in the generated asset id (VA-<code>-<number>, e.g.
// VA-LAP-10001) — shared between infra.routes.js (manual "Add Asset") and
// laptopRequests.routes.js (auto-created on fulfillment).
const ASSET_TYPE_CODE = {
  Laptop: 'LAP',
  Mobile: 'MOB',
  Monitor: 'MON',
  Peripheral: 'PER',
  Other: 'OTH',
};

export function assetSerialFor(category, assetId) {
  const code = ASSET_TYPE_CODE[category] || 'AST';
  return `VA-${code}-${10000 + assetId}`;
}
