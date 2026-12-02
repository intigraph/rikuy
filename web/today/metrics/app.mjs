import * as config from './config.mjs';
import {readMetrics} from './reader.mjs';
import {metricsView} from './model.mjs';
import {renderMetrics} from './view.mjs';
if(config.enabled)document.getElementById('metrics-status').textContent='Metrics · sources checked independently. Missing evidence is UNKNOWN.';
const root=document.getElementById('metrics-panels');
renderMetrics(root,metricsView());
readMetrics({...config,origin:location.origin}).then(view=>renderMetrics(root,view)).catch(()=>renderMetrics(root,metricsView()));
