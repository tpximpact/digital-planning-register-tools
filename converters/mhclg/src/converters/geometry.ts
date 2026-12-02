/**
 * GeoJSON -> Well-Known Text, for site.geometry.
 *
 * ODP holds the site boundary as GeoJSON (a Feature, or occasionally a bare geometry or a
 * FeatureCollection). The specification holds WKT. Coordinates are written as given (ODP uses
 * WGS84 longitude, latitude).
 */

type Position = number[]

interface GeometryLike {
  type?: unknown
  coordinates?: unknown
  geometries?: unknown
  geometry?: unknown
  features?: unknown
}

const position = (value: Position) => value.join(' ')
const ring = (value: Position[]) => `(${value.map(position).join(', ')})`
const polygon = (value: Position[][]) => `(${value.map(ring).join(', ')})`

const asObject = (value: unknown): GeometryLike | undefined =>
  value && typeof value === 'object' ? (value as GeometryLike) : undefined

const geometryToWkt = (geometry: GeometryLike): string | undefined => {
  const coordinates = geometry.coordinates
  switch (geometry.type) {
    case 'Point':
      return `POINT (${position(coordinates as Position)})`
    case 'MultiPoint':
      return `MULTIPOINT (${(coordinates as Position[]).map((p) => `(${position(p)})`).join(', ')})`
    case 'LineString':
      return `LINESTRING ${ring(coordinates as Position[])}`
    case 'MultiLineString':
      return `MULTILINESTRING (${(coordinates as Position[][]).map(ring).join(', ')})`
    case 'Polygon':
      return `POLYGON ${polygon(coordinates as Position[][])}`
    case 'MultiPolygon':
      return `MULTIPOLYGON (${(coordinates as Position[][][]).map(polygon).join(', ')})`
    case 'GeometryCollection': {
      const parts = (Array.isArray(geometry.geometries) ? geometry.geometries : [])
        .map((part) => toWkt(part))
        .filter((part): part is string => Boolean(part))
      return parts.length ? `GEOMETRYCOLLECTION (${parts.join(', ')})` : undefined
    }
    default:
      return undefined
  }
}

/** Returns undefined for anything that is not GeoJSON it understands */
export const toWkt = (value: unknown): string | undefined => {
  const object = asObject(value)
  if (!object) return undefined

  if (object.type === 'Feature') return toWkt(object.geometry)

  if (object.type === 'FeatureCollection') {
    const geometries = (Array.isArray(object.features) ? object.features : [])
      .map((feature) => asObject(feature)?.geometry)
      .map(asObject)
      .filter((geometry): geometry is GeometryLike => Boolean(geometry))
    if (geometries.length === 1) return toWkt(geometries[0])
    const polygons = geometries.filter((g) => g.type === 'Polygon')
    if (geometries.length > 1 && polygons.length === geometries.length) {
      return geometryToWkt({
        type: 'MultiPolygon',
        coordinates: polygons.map((g) => g.coordinates)
      })
    }
    return geometries.length
      ? geometryToWkt({ type: 'GeometryCollection', geometries })
      : undefined
  }

  try {
    return geometryToWkt(object)
  } catch {
    return undefined
  }
}
