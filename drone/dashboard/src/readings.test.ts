import assert from 'node:assert/strict'
import { test } from 'node:test'
import { minutesLeft, nearestPerson, overall, stage, toBoundary } from './readings.ts'
import type { State } from './stream.ts'

const state = (change: Partial<State> = {}): State =>
  ({ mode: 'holding', position: { x: 0, y: 0, altitude: 25 }, heading: 0, speed: 0, battery: 90, zone: null, ...change })

test('stages go from the alarm to landed', () => {
  assert.equal(stage('taking_off', false, 0), 1)
  assert.equal(stage('flying', false, 1), 1)
  assert.equal(stage('holding', true, 1), 2)
  assert.equal(stage('flying', true, 2), 2) // flying closer is still watching
  assert.equal(stage('returning', true, 2), 3)
  assert.equal(stage('landed', true, 3), 4)
  assert.equal(stage('error', true, 2), 2)
})

test('flying time comes from how fast the battery went down', () => {
  assert.equal(minutesLeft([{ at: 0, battery: 100 }, { at: 60, battery: 90 }], 20), 7)
  assert.equal(minutesLeft([{ at: 0, battery: 100 }, { at: 5, battery: 99 }], 20), null)
  assert.equal(minutesLeft([{ at: 0, battery: 100 }, { at: 60, battery: 15 }], 20), 0)
})

test('distances', () => {
  const person = { target_id: 'p', type: 'person', x: 3, y: 4, heading: 0, activity: '' } as const
  assert.equal(nearestPerson(state().position, [person, { ...person, type: 'truck', x: 1, y: 0 }]), 5)
  assert.equal(nearestPerson(state().position, []), null)
  assert.equal(toBoundary({ x: 90, y: 0, altitude: 25 }, { x_min: -100, x_max: 100, y_min: -75, y_max: 75 }), 10)
})

test('the worst problem wins', () => {
  assert.equal(overall(state(), 0.2, 20).level, 'good')
  assert.equal(overall(state({ battery: 28 }), 0.2, 20).level, 'watch')
  assert.equal(overall(state({ battery: 20 }), 0.2, 20).text, 'Battery low')
  assert.equal(overall(state({ battery: 20 }), 9, 20).text, 'No signal')
})
