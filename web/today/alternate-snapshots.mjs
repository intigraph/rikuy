import * as config from './reader-config.mjs';
import {snapshotPrivacy} from './snapshot-privacy.mjs';

export const privacy=snapshotPrivacy(config.controlledAsks,config.quoteSources);
