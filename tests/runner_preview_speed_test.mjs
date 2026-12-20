import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {
  STAGES, createPreviewRunnerState, createRunnerState, getStage,
  fallingRockPosition, restoreRunner, snapshotRunner, startJump, updateRunner, SCROLL_SPEED,
} from '../runner/game.js';

const {seconds} = JSON.parse(readFileSync(
  new URL('./fixtures/runner229-preview-inputs.json', import.meta.url)));
const sourceFor = id => STAGES.find(stage => stage.stageId === id);
const fresh = (id, character) => createPreviewRunnerState(id, sourceFor(id).stageVersion, character);

function replay(id, character, hz, frames, compareOriginal = false) {
  const state = createRunnerState(getStage(id, 2), character);
  const preview = fresh(id, character);
  const original = compareOriginal ? createRunnerState({...sourceFor(id)}, character) : null;
  const states = original ? [state, preview, original] : [state, preview];
  assert.deepEqual(state, preview);
  const landings = [], takeoffs = [];
  for (const run of states) run.mode = 'running';
  let next = 0;
  for (let frame = 0; state.mode === 'running'; frame++) {
    assert.ok(frame < Math.ceil(state.goalDistance / state.speed * hz) + 2);
    const jumping = frames[next] === frame;
    if (jumping) takeoffs.push(state.supportId);
    const {supportId, landingUntil} = state;
    for (const run of states) {
      if (jumping) assert.ok(startJump(run), `illegal jump at frame ${frame}`);
      updateRunner(run, 1 / hz);
    }
    if (jumping) next++;
    assert.equal(state.lives, 2);
    assert.equal(state.hitPoint, null);
    assert.deepEqual(state, preview);
    if (original) assert.deepEqual(state, original);
    if (state.supportId !== null &&
        (supportId !== state.supportId || landingUntil !== state.landingUntil)) {
      landings.push(state.supportId);
    }
  }
  assert.equal(next, frames.length);
  assert.equal(state.reason, 'clear');
  assert.equal(state.distance, state.goalDistance);
  return {state, landings, takeoffs};
}

for (const [id, times] of Object.entries(seconds)) {
  const character = 'shiba';
  const hz = 60;
  test(`${id} ${character} ${hz}Hz 正式・試遊`, t => {
    const frames = times.map(time => Math.ceil(time * hz - 1e-9));
    assert.equal(frames.length, id === 'S07' ? 30 : 34);
    const {state, landings, takeoffs} = replay(id, character, hz, frames, true);
    assert.equal(state.score, 100);
    assert.equal(state.lives, 2);
    assert.equal(new Set(landings.filter(id => id !== 'ground')).size, 18);
    assert.equal(state.lifts.filter(lift => landings.includes(lift.id)).length, id === 'S07' ? 7 : 8);
    if (id === 'S08') for (const chain of ['1,2,5', '24,25,26']) {
      assert.ok(`,${landings.join(',')},`.includes(`,${chain},`));
      assert.ok(`,${takeoffs.join(',')},`.includes(`,${chain},`));
    }
    t.diagnostic(`${state.score}点 / 残機${state.lives}`);
  });
}

test('補正値・元定義・別版・リトライ・切替', () => {
  const unchanged = structuredClone(STAGES);
  for (const id of Object.keys(seconds)) {
    const source = getStage(id, 1);
    assert.throws(() => createPreviewRunnerState(id, 1), RangeError);
    assert.equal(getStage(id, 99), undefined);
    assert.equal(getStage('S09', 1), undefined);
    assert.throws(() => createPreviewRunnerState('S09', 1), RangeError);
    for (const character of ['goldfish', 'salamander']) {
      const state = createRunnerState(source, character);
      const raw = createRunnerState({...source}, character);
      const ratio = state.speed / SCROLL_SPEED;
      const birdRatio = id === 'S07' && character === 'goldfish' ? 1 : ratio;
      assert.deepEqual(state, {
        ...raw,
        lifts: raw.lifts.map(lift => ({...lift, startTime: lift.startTime / ratio, speed: lift.speed * ratio})),
        birds: raw.birds.map(bird => Object.fromEntries(Object.entries(bird).map(([key, value]) =>
          [key, key === 'speed' ? value * birdRatio : key === 'period' ? value / birdRatio : value]))),
        spikes: raw.spikes.map(spike => ({...spike, period: spike.period / ratio})),
        fallingRocks: raw.fallingRocks.map(rock => ({...rock, warningTime: rock.warningTime / ratio,
          fallStartTime: rock.fallStartTime / ratio, fallDuration: rock.fallDuration / ratio})),
      });
      const checkpoint = createRunnerState(state);
      checkpoint.mode = 'running';
      updateRunner(checkpoint, 1 / 60);
      assert.deepEqual(restoreRunner({stageId: id, stageVersion: 1, characterId: character,
        score: checkpoint.score, snapshot: snapshotRunner(checkpoint)}), {...checkpoint, mode: 'paused'});
      assert.deepEqual(createRunnerState({...source, stageVersion: 2}, character),
        {...raw, stageVersion: 2});
      let retry = state;
      for (let n = 0; n < 3; n++) {
        retry.mode = 'running';
        updateRunner(retry, 1 / 60);
        retry = createRunnerState(retry);
        assert.deepEqual(retry, createRunnerState(source, character));
      }
      for (const next of ['goldfish', 'salamander']) assert.deepEqual(createRunnerState(retry, next), createRunnerState(source, next));
    }
  }
  for (const source of STAGES.slice(0, 6)) for (const character of ['goldfish', 'salamander']) {
    assert.deepEqual(fresh(source.stageId, character), createRunnerState(source, character));
  }
  assert.deepEqual(STAGES, unchanged);
});

test('版2のなまけものは元の障害物速度とリフト補正を使用', () => {
  for (const id of Object.keys(seconds)) {
    const source = getStage(id, 2);
    assert.equal(sourceFor(id), source);
    assert.deepEqual(source, {...getStage(id, 1), stageVersion: 2});
    const state = fresh(id, 'sloth');
    const ratio = state.speed / SCROLL_SPEED;
    assert.equal(state.abilityVersion, 1);
    assert.deepEqual(state.birds, source.birds);
    assert.deepEqual(state.spikes, source.spikes);
    assert.deepEqual(state.crumbling, source.crumbling);
    assert.deepEqual(state.lifts, source.lifts.map(lift => ({
      ...lift, startTime: lift.startTime / ratio, speed: lift.speed * ratio,
    })));
    for (const [index, rock] of state.fallingRocks.entries()) {
      const raw = source.fallingRocks[index];
      assert.equal(rock.fallDuration, raw.fallDuration);
      assert.ok(Math.abs(rock.fallStartTime * state.speed - raw.fallStartTime * SCROLL_SPEED) < 1e-8);
      const warningLead = raw.fallStartTime - raw.warningTime;
      assert.ok(Math.abs(rock.fallStartTime - rock.warningTime - warningLead) < 1e-8);
      assert.equal(fallingRockPosition({...state, elapsed: rock.warningTime}, rock).phase, 'warning');
      assert.equal(fallingRockPosition({...state, elapsed: rock.fallStartTime}, rock).phase, 'falling');
      assert.equal(fallingRockPosition({...state, elapsed: rock.fallStartTime + raw.fallDuration}, rock).phase, 'landed');
    }
    state.mode = 'running';
    updateRunner(state, 1 / 60);
    assert.deepEqual(createRunnerState(state), fresh(id, 'sloth'));
  }
});
