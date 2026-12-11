import type { Config } from '../config/schema.ts';
import type { Io, Logger } from '../io.ts';
import { CsvWriter } from '../output/csv.ts';
import { openSink } from '../output/sink.ts';
import { compileNormalizeOptions } from '../url/normalize.ts';
import { TOOL_NAME, VERSION } from '../version.ts';
import { mapPages } from './match.ts';
import type { MapResult } from './match.ts';
import { loadOverrides } from './overrides.ts';
import { loadPages } from './pages.ts';
import { compileRule } from './rules.ts';
import {
  MAP_CSV_COLUMNS,
  MAP_FORMAT_VERSION,
  UNMAPPED_CSV_COLUMNS,
  mappingCsvValues,
  unmappedCsvValues,
} from './record.ts';

export interface RunMapOptions {
  readonly oldFile: string;
  readonly newFile: string;
  readonly overridesFile: string | null;
  readonly config: Config;
  /** Output paths ("-" for stdout), or null to skip. */
  readonly csvPath: string | null;
  readonly unmappedPath: string | null;
  readonly jsonPath: string | null;
  readonly io: Io;
  readonly logger: Logger;
}

export interface RunMapResult extends MapResult {
  readonly outputs: readonly string[];
}

/** Everything `map --json` writes. The same inputs always give the same bytes. */
export function mapJson(result: MapResult, options: RunMapOptions): unknown {
  return {
    tool: TOOL_NAME,
    version: VERSION,
    kind: 'map',
    formatVersion: MAP_FORMAT_VERSION,
    inputs: { old: options.oldFile, new: options.newFile, overrides: options.overridesFile },
    config: { map: options.config.map, normalize: options.config.normalize },
    summary: result.summary,
    mappings: result.mappings,
    unmapped: result.unmapped,
  };
}

export async function runMap(options: RunMapOptions): Promise<RunMapResult> {
  const { io, logger } = options;
  const [oldList, newList, overrides] = await Promise.all([
    loadPages(options.oldFile, io.cwd),
    loadPages(options.newFile, io.cwd),
    options.overridesFile === null ? [] : loadOverrides(options.overridesFile, io.cwd),
  ]);
  for (const list of [oldList, newList]) {
    if (list.invalid.length > 0) {
      logger.warn(
        `${list.file}: skipped ${String(list.invalid.length)} rows without an absolute http(s) URL`,
      );
    }
  }
  logger.debug(
    `Loaded ${String(oldList.pages.length)} old and ${String(newList.pages.length)} new URLs`,
  );

  const { map, normalize } = options.config;
  const result = mapPages(oldList.pages, newList.pages, {
    normalize: compileNormalizeOptions(normalize),
    reviewThreshold: map.reviewThreshold,
    fallbackToHome: map.fallbackToHome,
    titleMinSimilarity: map.titleMinSimilarity,
    rules: map.rules.map((rule) => compileRule(rule, normalize.lowercase)),
    overrides,
  });

  const outputs: string[] = [];
  if (options.csvPath !== null) {
    const sink = await openSink(options.csvPath, io);
    const writer = new CsvWriter(sink.stream, MAP_CSV_COLUMNS);
    for (const mapping of result.mappings) await writer.write(mappingCsvValues(mapping));
    await sink.close();
    outputs.push(sink.label);
  }
  if (options.unmappedPath !== null) {
    const sink = await openSink(options.unmappedPath, io);
    const writer = new CsvWriter(sink.stream, UNMAPPED_CSV_COLUMNS);
    for (const row of result.unmapped) await writer.write(unmappedCsvValues(row));
    await sink.close();
    outputs.push(sink.label);
  }
  if (options.jsonPath !== null) {
    const sink = await openSink(options.jsonPath, io);
    sink.stream.write(`${JSON.stringify(mapJson(result, options), null, 2)}\n`);
    await sink.close();
    outputs.push(sink.label);
  }
  return { ...result, outputs };
}
