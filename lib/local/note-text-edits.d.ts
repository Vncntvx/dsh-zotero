import type { ZoteroNoteTextEdit } from '../types.js';
export declare function noteTextRuns(html: string): (Pick<ZoteroNoteTextEdit, "offset" | "text"> & {
    end: number;
})[];
export declare function applyNoteTextEdits(html: string, edits: readonly ZoteroNoteTextEdit[]): string;
//# sourceMappingURL=note-text-edits.d.ts.map