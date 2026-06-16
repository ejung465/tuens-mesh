/**
 * Type augmentation for `polygon-clipping`.
 *
 * The package's bundled .d.ts declares NAMED function exports, but its actual
 * ESM build ships a single DEFAULT export object (`export { index as default }`).
 * Vite/esbuild resolve the default at runtime, so we use a default import — and
 * teach TypeScript about that default here. We deliberately do NOT redeclare
 * Pair/Ring/Polygon/MultiPolygon (the bundled d.ts already exports them; this
 * block merges with it, so redeclaring would be a duplicate-identifier error).
 */
declare module "polygon-clipping" {
  const polygonClipping: {
    union(
      geom: Polygon | MultiPolygon,
      ...geoms: (Polygon | MultiPolygon)[]
    ): MultiPolygon;
    intersection(
      geom: Polygon | MultiPolygon,
      ...geoms: (Polygon | MultiPolygon)[]
    ): MultiPolygon;
    xor(
      geom: Polygon | MultiPolygon,
      ...geoms: (Polygon | MultiPolygon)[]
    ): MultiPolygon;
    difference(
      subjectGeom: Polygon | MultiPolygon,
      ...clipGeoms: (Polygon | MultiPolygon)[]
    ): MultiPolygon;
  };
  export default polygonClipping;
}
