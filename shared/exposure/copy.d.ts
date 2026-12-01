import type { ExposureResult } from './exposure.js';
export const NOT_RETURNED_LABEL: 'DID NOT COME BACK';
export const NOT_RETURNED_COPY: string;
export const WEB_METHOD_CHANGE_SENTENCE: string;
export const EMAIL_METHOD_CHANGE_SENTENCE: string;
export const FORBIDDEN_WORDS: readonly string[];
export function headlineLine(result: ExposureResult | null | undefined): string | null;
export function displayLines(result: ExposureResult | null | undefined): {
  headline: string | null; position: string | null; recoverable: string | null; notReturnedLabel: string; notReturnedNote: string;
} | null;
