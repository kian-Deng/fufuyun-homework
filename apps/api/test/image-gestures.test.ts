import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageDoubleTap,imageSwipe,galleryIndex} from '../../web/src/image-gestures.ts';
test('gallery swipes distinguish horizontal paging from scrolling, jitter and pinch gestures',()=>{
 const swipe=imageSwipe(),point=[{clientX:150,clientY:100}];
 swipe.start(point,1000);assert.equal(swipe.end([{clientX:60,clientY:105}],1200),1);
 swipe.start(point,2000);assert.equal(swipe.end([{clientX:240,clientY:105}],2200),-1);
 swipe.start(point,3000);assert.equal(swipe.end([{clientX:145,clientY:210}],3200),0);
 swipe.start(point,4000);assert.equal(swipe.end([{clientX:140,clientY:105}],4200),0);
 swipe.start([...point,...point],5000);assert.equal(swipe.end(point,5200),0);
 swipe.start(point,6000);swipe.cancel();assert.equal(swipe.end([{clientX:30,clientY:100}],6200),0);
 swipe.start(point,7000);assert.equal(swipe.end([{clientX:30,clientY:100}],8200),0);
 assert.equal(galleryIndex(0,-1,3),0);assert.equal(galleryIndex(2,1,3),2);assert.equal(galleryIndex(1,1,3),2);assert.equal(galleryIndex(0,1,1),0);assert.equal(galleryIndex(0,1,0),0);
});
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
