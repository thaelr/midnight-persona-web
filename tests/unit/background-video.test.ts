import assert from 'node:assert/strict';
import {test} from 'node:test';
import {backgroundComposition, bufferedThroughEnd, canPrepareAmbient} from '../../src/lib/backgroundVideo';

const ranges = (...segments: [number, number][]): TimeRanges => ({
  length: segments.length,
  start: index => segments[index][0],
  end: index => segments[index][1],
});

test('background composition follows viewport geometry rather than a width breakpoint', () => {
  assert.equal(backgroundComposition(1440, 900), 'landscape');
  assert.equal(backgroundComposition(390, 844), 'portrait');
  assert.equal(backgroundComposition(820, 1180), 'portrait');
  assert.equal(backgroundComposition(500, 500), 'landscape');
});

test('the same buffered range must contain the playhead and reach the end', () => {
  assert.ok(bufferedThroughEnd(ranges([0, 2], [3, 9.75]), 4, 10));
  assert.ok(!bufferedThroughEnd(ranges([0, 5], [5.01, 10]), 4, 10));
  assert.ok(!bufferedThroughEnd(ranges([4.1, 10]), 4, 10));
  assert.ok(!bufferedThroughEnd(ranges([0, 9.74]), 4, 10));
  assert.ok(!bufferedThroughEnd(ranges([0, 10]), 4, Infinity));
});

test('ambient preload needs two seconds of playing intro with future data', () => {
  const ready = {buffered:ranges([0, 10]),currentTime:2,duration:10,paused:false,seeking:false,readyState:3,HAVE_FUTURE_DATA:3 as const};
  assert.ok(canPrepareAmbient(ready));
  for (const blocked of [{currentTime:1.99},{seeking:true},{paused:true},{readyState:2},{buffered:ranges([0, 2.5], [3, 10])}]) {
    assert.ok(!canPrepareAmbient({...ready,...blocked}));
  }
});
