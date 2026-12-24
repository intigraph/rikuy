import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

test('the device zone controls the day, clock and summer offset',()=>{
  const script=`
    import {localTime} from './web/today/local-time.mjs';
    console.log(JSON.stringify([
      localTime('2026-01-01T02:15:00Z'),
      localTime('2026-07-01T02:15:00Z',{clockOnly:true}),
      localTime('bad'),localTime(null)
    ]));`;
  const inZone=TZ=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ}}));
  const [winter,summer,invalid,missing]=inZone('America/New_York');
  assert.match(winter,/Dec 31(?: 2025)?, 21:15 EST/);
  assert.equal(summer,'22:15 EDT');
  assert.equal(invalid,'UNKNOWN');
  assert.equal(missing,'UNKNOWN');
  assert.match(inZone('Asia/Tokyo')[0],/Jan 1(?: 2026)?, 11:15 /);
});
