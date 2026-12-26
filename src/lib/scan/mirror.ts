import 'server-only';

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  applyRegistryMirrorSchema,
  countReadingsIn,
  declarationsIn,
  newestReadingIn,
  readingIn,
  rememberReadingIn,
  searchReadingsIn,
  topReadingsIn,
  type Declaration,
  type LastReading,
} from './last-reading';

import type { ScanAgentDetail } from './types';

/**
 * The database behind Pokter's own last reading of each agent.
 *
 * Why it is kept at all, and the rule that keeps it honest, are in
 * `last-reading.ts`, which holds the behaviour; this file owns only the
 * file on disk and the one instance of it.
 */
class RegistryMirror {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL');
    applyRegistryMirrorSchema(this.db);
  }

  remember(agent: ScanAgentDetail, readAt?: string): void {
    rememberReadingIn(this.db, agent, readAt);
  }

  get(chainId: number, tokenId: string): LastReading | undefined {
    return readingIn(this.db, chainId, tokenId);
  }

  search(chainId: number, term: string, limit: number): LastReading[] {
    return searchReadingsIn(this.db, chainId, term, limit);
  }

  top(chainId: number, limit: number): LastReading[] {
    return topReadingsIn(this.db, chainId, limit);
  }

  declarations(chainId: number, tokenIds: string[]): Map<string, Declaration> {
    return declarationsIn(this.db, chainId, tokenIds);
  }

  count(chainId: number): number {
    return countReadingsIn(this.db, chainId);
  }

  readAt(chainId: number): string | null {
    return newestReadingIn(this.db, chainId);
  }
}

let store: RegistryMirror | null = null;
export function getRegistryMirror(): RegistryMirror {
  store ??= new RegistryMirror(process.env.REGISTRY_DB_PATH ?? './data/registry.db');
  return store;
}

export type { RegistryMirror };
