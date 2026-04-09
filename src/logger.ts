import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import { swapConfig } from './swapConfig';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const LEVEL_COLOR: Record<LogLevel, (s: string) => string> = {
  debug: chalk.gray,
  info: chalk.white,
  warn: chalk.yellow,
  error: chalk.red,
};

let logStream: fs.WriteStream | null = null;
let currentLogFile: string = '';

function ensureLogStream(): void {
  const logDir = swapConfig.LOG_DIR;
  if (!logDir) return;

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const logFile = path.join(logDir, `bot-${today}.log`);

  if (logFile === currentLogFile && logStream) return;

  if (logStream) {
    logStream.end();
  }

  fs.mkdirSync(logDir, { recursive: true });
  logStream = fs.createWriteStream(logFile, { flags: 'a' });
  currentLogFile = logFile;
}

function formatEntry(level: LogLevel, category: string, message: string, data?: Record<string, unknown>): string {
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    cat: category,
    msg: message,
  };
  if (data) entry.data = data;
  return JSON.stringify(entry);
}

class Logger {
  private category: string;

  constructor(category: string) {
    this.category = category;
  }

  private log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
    const configLevel = swapConfig.LOG_LEVEL as LogLevel;
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[configLevel]) return;

    const colorFn = LEVEL_COLOR[level];
    const prefix = `[${this.category}]`;
    console.log(colorFn(`${prefix} ${message}`));

    ensureLogStream();
    if (logStream) {
      logStream.write(formatEntry(level, this.category, message, data) + '\n');
    }
  }

  debug(message: string, data?: Record<string, unknown>): void {
    this.log('debug', message, data);
  }

  info(message: string, data?: Record<string, unknown>): void {
    this.log('info', message, data);
  }

  warn(message: string, data?: Record<string, unknown>): void {
    this.log('warn', message, data);
  }

  error(message: string, data?: Record<string, unknown>): void {
    this.log('error', message, data);
  }
}

export function createLogger(category: string): Logger {
  return new Logger(category);
}

export function closeLogStream(): void {
  if (logStream) {
    logStream.end();
    logStream = null;
    currentLogFile = '';
  }
}
