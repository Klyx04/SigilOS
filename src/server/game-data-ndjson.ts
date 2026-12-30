/**
 * Lecture en flux des datasets du snapshot client (`*.ndjson.gz`, un JSON par ligne) —
 * partagée par le changelog Discord (Lot 2 ter) et l'audit d'obsolescence (Lot 2 bis),
 * sans charger tout un dataset en mémoire.
 */

import { createReadStream } from "node:fs";
import { compose } from "node:stream";
import { createGunzip } from "node:zlib";

const MAX_JSON_LINE_BYTES = 4 * 1024 * 1024;

export async function* streamNdjsonRecords(filePath: string): AsyncGenerator<Record<string, unknown>> {
    const stream = compose(createReadStream(filePath), createGunzip());
    let buffer: Buffer = Buffer.alloc(0);
    let oversized = false;
    const parseLine = (lineBuffer: Buffer): Record<string, unknown> | null => {
        let line = lineBuffer;
        if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
        if (line.length === 0) return null;
        try {
            const parsed: unknown = JSON.parse(line.toString("utf8"));
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : null;
        } catch {
            return null;
        }
    };
    for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        buffer = buffer.length > 0 ? Buffer.concat([buffer, buf]) : buf;
        let newline = buffer.indexOf(0x0a);
        while (newline !== -1) {
            if (!oversized) {
                const record = parseLine(buffer.subarray(0, newline));
                if (record) yield record;
            }
            oversized = false;
            buffer = buffer.subarray(newline + 1);
            newline = buffer.indexOf(0x0a);
        }
        if (buffer.length > MAX_JSON_LINE_BYTES) {
            oversized = true;
            buffer = Buffer.alloc(0);
        }
    }
    if (!oversized && buffer.length > 0) {
        const record = parseLine(buffer);
        if (record) yield record;
    }
}
