// Deployment-owned admission: public builds never start live readers.
export const enabled=false;
export const readerOrigin=location.origin;
export const liveFeed=false;

// Signing and native settlement require a separately admitted deployment factory.
export const askDecisionsEnabled=false;

// Layout admission is separate from the other Today sources.
export const layoutEnabled=false;
export const layoutSource=null;
