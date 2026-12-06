import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageDoubleTap} from '../../web/src/image-gestures.ts';
test('image double tap closes, while isolated taps, drags and multi-touch do not',()=>{
 const tap=imageDoubleTap(),point=[{clientX:100,clientY:100}];
 tap.start(point,1000);assert.equal(tap.end(point,1050),false);
 tap.start(point,1200);assert.equal(tap.end(point,1250),true);
 tap.start(point,2000);assert.equal(tap.end(point,2050),false);
 tap.start(point,2600);assert.equal(tap.end(point,2650),false);
 tap.start(point,2700);assert.equal(tap.end([{clientX:200,clientY:200}],2750),false);
 tap.start(point,2800);assert.equal(tap.end(point,2850),false);
 tap.start([...point,...point],2900);assert.equal(tap.end(point,2950),false);
 tap.start(point,3000);tap.cancel();assert.equal(tap.end(point,3050),false);
 tap.start(point,4000);assert.equal(tap.end(point,4500),false);
});
