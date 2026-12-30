import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headingToTurn, toThree } from './convert.ts'

test('up is y, and north is minus z', () => {
  assert.deepEqual(toThree(20, 65, 25), [20, 25, -65])
})

test('heading east turns a north-facing model to the right', () => {
  const turn = headingToTurn(90)
  // Turning (0, 0, -1) around y gives (-sin, 0, -cos).
  assert.ok(Math.abs(-Math.sin(turn) - 1) < 1e-9)
  assert.ok(Math.abs(Math.cos(turn)) < 1e-9)
})
