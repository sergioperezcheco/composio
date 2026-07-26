import type { PlatformError } from '@effect/platform/Error';
import { FileSystem } from '@effect/platform/FileSystem';
import { Path } from '@effect/platform/Path';
import { Effect, pipe } from 'effect';
import { type RawSourceMap, SourceMapConsumer } from 'source-map-js';

import { readJsonEffect } from 'effect-errors/dependencies/fs';

import type { ErrorLocation } from './get-error-location-from-file-path';
import { getSourceCode, type SourceCode } from './get-source-code';

export interface ErrorRelatedSources {
  _tag: 'sources';
  name: string;
  source: SourceCode[];
  runPath: string;
  sourcesPath: string | undefined;
}

export interface RawErrorLocation extends ErrorLocation {
  _tag: 'location';
  name: string;
}

// Source-map data is optional diagnostic metadata used to enrich a captured
// error with the original source location. It must never fail the whole capture
// pipeline: if the adjacent .map file is missing, empty, or malformed, we fall
// back to the raw compiled location the stack frame already points at. This
// keeps the primary diagnostic (the error the user actually needs to see)
// intact instead of replacing it with a JSON parse failure.
const rawLocationFallback = (name: string, location: ErrorLocation): RawErrorLocation => ({
  _tag: 'location',
  name,
  ...location,
  filePath: location.filePath.replace(process.cwd(), ''),
});

export const getSourcesFromMapFile = (
  name: string,
  location: ErrorLocation
): Effect.Effect<ErrorRelatedSources | RawErrorLocation | undefined, PlatformError, FileSystem | Path> =>
  pipe(
    Effect.gen(function* () {
      const fs = yield* FileSystem;
      const path = yield* Path;
      const fileExists = yield* fs.exists(`${location.filePath}.map`);
      if (!fileExists) {
        return rawLocationFallback(name, location);
      }

      // A present but malformed .map should degrade the same way as a missing
      // one, rather than surfacing a JsonParsingError that aborts captureErrors.
      const data = yield* readJsonEffect<RawSourceMap>(`${location.filePath}.map`).pipe(
        Effect.catchTag('JsonParsingError', () => Effect.succeed(null))
      );
      if (data === null) {
        return rawLocationFallback(name, location);
      }

      const hasNoData = data?.version === undefined || data?.sources === undefined;
      if (hasNoData) {
        return;
      }

      const consumer = new SourceMapConsumer(data);
      const sources = consumer.originalPositionFor({
        column: location.column,
        line: location.line,
      });
      if (sources.source === null || sources.line === null || sources.column === null) {
        return;
      }

      const absolutePath = path.resolve(
        location.filePath.substring(0, location.filePath.lastIndexOf('/')),
        sources.source
      );
      const isNodeModules = absolutePath.startsWith(`${process.cwd()}/node_modules`);
      if (isNodeModules) {
        return;
      }
      const source = yield* getSourceCode(
        {
          filePath: absolutePath,
          line: sources.line,
          column: sources.column,
        },
        true
      );

      return {
        _tag: 'sources' as const,
        name,
        runPath: `${location.filePath}:${location.line}:${location.column}`,
        sourcesPath: `${absolutePath}:${sources.line}:${sources.column + 1}`,
        source,
      };
    }),
    Effect.withSpan('get-sources-from-map-file', {
      attributes: { location: JSON.stringify(location) },
    })
  );
