import type { ZoteroCreateAnnotationsRequest, ZoteroCreateAnnotationsResult, ZoteroDeleteAnnotationRequest, ZoteroDeleteAnnotationResult } from '../types.js';
import type { WriteDomainDeps } from './write-deps.js';
export declare function annotationCreateEntries(request: ZoteroCreateAnnotationsRequest): {
    itemType: string;
    parentItem: string;
    annotationType: "highlight" | "underline";
    annotationText: string;
    annotationColor: string;
    annotationComment: string;
    annotationPageLabel: string;
    annotationSortIndex: string;
    annotationPosition: string;
}[];
export declare function createAnnotations(deps: WriteDomainDeps, request: ZoteroCreateAnnotationsRequest, signal?: AbortSignal): Promise<ZoteroCreateAnnotationsResult>;
export declare function deleteAnnotation(deps: WriteDomainDeps, { annotation, expectedVersion }: ZoteroDeleteAnnotationRequest, signal?: AbortSignal): Promise<ZoteroDeleteAnnotationResult>;
//# sourceMappingURL=write-annotations.d.ts.map