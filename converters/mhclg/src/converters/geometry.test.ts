import { describe, expect, it } from 'bun:test'
import { toWkt } from './geometry'

const square = [
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 0]
  ]
]

describe('toWkt', () => {
  it('converts a Feature', () => {
    expect(
      toWkt({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: square },
        properties: null
      })
    ).toBe('POLYGON ((0 0, 1 0, 1 1, 0 0))')
  })

  it('converts bare geometries', () => {
    expect(toWkt({ type: 'Point', coordinates: [-0.1, 51.5] })).toBe(
      'POINT (-0.1 51.5)'
    )
    expect(
      toWkt({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1]
        ]
      })
    ).toBe('LINESTRING (0 0, 1 1)')
    expect(toWkt({ type: 'MultiPolygon', coordinates: [square, square] })).toBe(
      'MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((0 0, 1 0, 1 1, 0 0)))'
    )
    expect(
      toWkt({
        type: 'MultiPoint',
        coordinates: [
          [0, 0],
          [1, 1]
        ]
      })
    ).toBe('MULTIPOINT ((0 0), (1 1))')
  })

  it('joins a FeatureCollection of polygons into a MultiPolygon', () => {
    const feature = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: square }
    }
    expect(
      toWkt({ type: 'FeatureCollection', features: [feature, feature] })
    ).toBe('MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((0 0, 1 0, 1 1, 0 0)))')
    expect(toWkt({ type: 'FeatureCollection', features: [feature] })).toBe(
      'POLYGON ((0 0, 1 0, 1 1, 0 0))'
    )
  })

  it('returns undefined for anything else', () => {
    expect(toWkt(undefined)).toBeUndefined()
    expect(toWkt('POLYGON')).toBeUndefined()
    expect(toWkt({ type: 'Circle' })).toBeUndefined()
    expect(toWkt({ type: 'Polygon', coordinates: null })).toBeUndefined()
  })
})
