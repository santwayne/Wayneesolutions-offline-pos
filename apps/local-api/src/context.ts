import type { Config } from './config';
import type { DB } from './db/database';
import type { Logger } from './lib/logger';

export interface AppContext {
  config: Config;
  /** Mutable so a restore can swap the open database. */
  db: DB;
  logger: Logger;
  jwtSecret: string;
}
