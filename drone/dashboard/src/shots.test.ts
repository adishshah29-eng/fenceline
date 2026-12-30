import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shots } from './shots.ts'
import type { Actor, State } from './stream.ts'

const drone = (x: number, y: number, heading = 0): State =>
  ({ mode: 'holding', position: { x, y, altitude: 25 }, heading, speed: 0, battery: 90, zone: null })
const person: Actor = { target_id: 'person_1', type: 'person', x: 0, y: 0, heading: 180, activity: 'carrying cable' }
const truck: Actor = { target_id: 'truck_1', type: 'truck', x: 0, y: 0, heading: 90, activity: 'parked' }

test('photographs a person who is close and in view, and says what they do only when near enough', () => {
  assert.equal(shots(drone(0, -20), [person])[0]!.note, 'carrying cable')
  assert.equal(shots(drone(0, -28), [person])[0]!.note, '')
  assert.deepEqual(shots(drone(0, -35), [person]), [])
  assert.deepEqual(shots(drone(0, -20, 180), [person]), []) // looking the other way
})

test('a photo of someone with cable, or of a face, is a better one', () => {
  const score = (change: Partial<Actor>) => shots(drone(0, -20), [{ ...person, ...change }])[0]!.score
  assert.ok(score({}) > score({ activity: 'walking' }))
  assert.ok(score({}) > score({ heading: 0 }))
})

test('reads a number plate from behind or in front, not from the side', () => {
  assert.equal(shots(drone(-20, 0, 90), [truck])[0]!.rear, true)
  assert.equal(shots(drone(20, 0, 270), [truck])[0]!.rear, false)
  assert.deepEqual(shots(drone(0, -20), [truck]), [])
})

test('no photos from the ground', () => {
  const landed = drone(0, -20)
  landed.position.altitude = 0
  assert.deepEqual(shots(landed, [person]), [])
})
