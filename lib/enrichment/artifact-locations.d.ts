import { type ZoteroArtifactLocationView, type ZoteroArtifactRegionTextView, type ZoteroArtifactTextRegion } from '../contract.js';
export declare const ARTIFACT_LOCATION_FILE_BYTES: number;
export declare const ARTIFACT_LOCATION_READ_BYTES: number;
/** Only whole cached text blocks contained by the capture can be quoted. */
export declare function artifactRegionTextOf(rows: unknown, regions: readonly ZoteroArtifactTextRegion[], pageCount?: number): ZoteroArtifactRegionTextView | undefined;
/** Flat MinerU content lists use zero-based pages. Other formats lack this coordinate contract. */
export declare function artifactLocationsOf(rows: unknown, pageCount?: number): readonly ZoteroArtifactLocationView[] | undefined;
//# sourceMappingURL=artifact-locations.d.ts.map