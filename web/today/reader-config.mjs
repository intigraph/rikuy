// Deployment-owned admission: public builds never start live readers.
export const enabled=false;
export const readerOrigin=location.origin;
export const liveFeed=false;

// Held-work titles in one batched read; on only after daily_brief_held_titles_v1 is registered.
export const heldTitleBatch=false;

// Host name that the lifecycle writer records in its head. Held work stays
// UNKNOWN until a deployment sets it.
export const heldHost='';

// Signing requires a separately admitted deployment factory.
export const askDecisionsEnabled=false;

// Exact sources shown as private cards that only the signed path can answer.
// See controlled-asks.mjs for the entry shape. Never commit real entries here.
export const controlledAsks=[];
// Item IRIs of records known to quote private text without attribution.
export const quoteSources=[];

// Push enrollment is separately admitted; only a public VAPID key belongs here.
export const notificationsEnabled=false;
export const pushVapidPublicKey='';

// Execution outcomes need separately admitted executor evidence. A deployment
// sets this and supplies verifiedExecution from outcome/execution-projection.mjs.
export const outcomesEnabled=false;
