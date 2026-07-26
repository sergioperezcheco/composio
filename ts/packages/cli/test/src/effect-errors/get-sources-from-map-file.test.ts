import { describe, expect, it } from '@effect/vitest';
import { BunFileSystem, BunPath } from '@effect/platform-bun';
import { Effect } from 'effect';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getSourcesFromMapFile } from 'src/effect-errors/sourcemaps/get-sources-from-map-file';

// A malformed adjacent .map file must not abort the error-capture pipeline.
// Before the fix, readJsonEffect surfaced a JsonParsingError that propagated
// all the way up through captureErrors, swallowing the primary diagnostic.
// The expected behaviour is to fall back to the raw compiled location, the
// same shape returned when no .map file exists at all.

describe('getSourcesFromMapFile', () => {
  it.effect('falls back to the raw location when the .map file is malformed JSON', () =>
    getSourcesFromMapFile('foo', {
      filePath: path.join(createDirWithMalformedMap(), 'foo.js'),
      line: 1,
      column: 0,
    }).pipe(
      Effect.provide([BunFileSystem.layer, BunPath.layer]),
      Effect.flatMap(result => {
        expect(result).toBeDefined();
        expect(result?._tag).toBe('location');
        return Effect.void;
      })
    )
  );

  it.effect('returns the raw location when no .map file exists', () =>
    getSourcesFromMapFile('bar', {
      filePath: path.join(createDirWithoutMap(), 'bar.js'),
      line: 1,
      column: 0,
    }).pipe(
      Effect.provide([BunFileSystem.layer, BunPath.layer]),
      Effect.flatMap(result => {
        expect(result).toBeDefined();
        expect(result?._tag).toBe('location');
        return Effect.void;
      })
    )
  );
});

// Creates a temp dir with foo.js and an adjacent foo.js.map containing invalid
// JSON. The temp dir is cleaned up via the process exit hook; vitest never sees
// a real failure from the map parse because the fix degrades gracefully.
function createDirWithMalformedMap(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'composio-sourcemap-'));
  const filePath = path.join(dir, 'foo.js');
  fs.writeFileSync(filePath, 'console.log(1)\n');
  fs.writeFileSync(`${filePath}.map`, '{ this is not valid json');
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createDirWithoutMap(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'composio-sourcemap-'));
  const filePath = path.join(dir, 'bar.js');
  fs.writeFileSync(filePath, 'console.log(2)\n');
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
