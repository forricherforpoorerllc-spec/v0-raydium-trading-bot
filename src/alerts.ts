import fetch from 'node-fetch';
import { swapConfig } from './swapConfig';
import { createLogger } from './logger';

const log = createLogger('alerts');

export type AlertType = 'crash' | 'whale' | 'pnl' | 'sweep' | 'shutdown' | 'info';

interface AlertPayload {
  type: AlertType;
  title: string;
  message: string;
  data?: Record<string, unknown>;
}

/**
 * Send an alert to the configured webhook URL (Discord/Telegram/Slack).
 * No-op if ALERT_WEBHOOK_URL is not configured.
 * Never throws — alerts are best-effort.
 */
export async function sendAlert(payload: AlertPayload, post: typeof fetch = fetch): Promise<void> {
  // Prefer the exact per-user process environment configured at worker start.
  // An explicit empty saved URL disables delivery, even if a legacy cached
  // config had an endpoint.
  const url = process.env.ALERT_WEBHOOK_URL ?? swapConfig.ALERT_WEBHOOK_URL;
  if (!url) return;
  // ALERT_TYPES is saved in the dashboard and inherited by this exact worker.
  // An absent preference retains legacy behavior; an explicitly empty
  // preference disables notifications without silently re-enabling them.
  const configuredTypes = process.env.ALERT_TYPES;
  if (configuredTypes !== undefined) {
    const enabled = new Set(configuredTypes.split(',').map(v => v.trim()).filter(Boolean));
    const category = payload.type === 'info' || payload.type === 'shutdown' ||
      payload.type === 'sweep' ? 'status' : payload.type;
    if (!enabled.has(category)) return;
  }

  const emoji: Record<AlertType, string> = {
    crash: '🚨',
    whale: '🐋',
    pnl: '📊',
    sweep: '💰',
    shutdown: '🛑',
    info: 'ℹ️',
  };

  const body = {
    // Discord webhook format (also works with many generic webhook receivers)
    content: `${emoji[payload.type]} **[${payload.type.toUpperCase()}] ${payload.title}**\n${payload.message}`,
    // Embed for richer Discord display
    embeds: [
      {
        title: `${emoji[payload.type]} ${payload.title}`,
        description: payload.message,
        color: payload.type === 'crash' ? 0xff0000 : payload.type === 'pnl' ? 0x00ff00 : 0x0099ff,
        timestamp: new Date().toISOString(),
        fields: payload.data
          ? Object.entries(payload.data).map(([name, value]) => ({
              name,
              value: String(value),
              inline: true,
            }))
          : [],
      },
    ],
  };

  try {
    const resp = await post(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      log.warn(`Alert webhook returned ${resp.status}: ${await resp.text().catch(() => '')}`);
    }
  } catch (err: any) {
    log.warn(`Alert webhook failed: ${err.message}`);
  }
}

/** Convenience: alert on bot crash / restart */
export async function alertCrash(error: Error, context?: string): Promise<void> {
  await sendAlert({
    type: 'crash',
    title: 'Bot Crashed',
    message: `${context ? context + ': ' : ''}${error.message}`,
    data: { stack: error.stack?.slice(0, 500) || 'N/A' },
  });
}

/** Convenience: per-lap P&L summary */
export async function alertPnL(lap: number, lapNet: number, sessionNet: number): Promise<void> {
  const sign = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(6);
  await sendAlert({
    type: 'pnl',
    title: `Lap ${lap} Complete`,
    message: `Lap: ${sign(lapNet)} SOL | Session: ${sign(sessionNet)} SOL`,
    data: { lap, lapNet: lapNet.toFixed(6), sessionNet: sessionNet.toFixed(6) },
  });
}

/** Convenience: cold wallet sweep */
export async function alertSweep(amount: number, coldAddress: string, txSig: string): Promise<void> {
  await sendAlert({
    type: 'sweep',
    title: 'Cold Wallet Sweep',
    message: `Sent ${amount.toFixed(6)} SOL to ${coldAddress.slice(0, 16)}...`,
    data: { amount: amount.toFixed(6), tx: txSig },
  });
}

/** Convenience: graceful shutdown */
export async function alertShutdown(reason: string): Promise<void> {
  await sendAlert({
    type: 'shutdown',
    title: 'Bot Shutting Down',
    message: reason,
  });
}
