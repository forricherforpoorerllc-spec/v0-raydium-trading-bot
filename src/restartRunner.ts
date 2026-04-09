export interface AutoRestartOptions<TState> {
  initialState: TState;
  maxAttempts: number;
  cooldownBaseMs: number;
  run: (state: TState, flag: { value: boolean }) => Promise<void>;
  reloadState?: () => Promise<TState | undefined>;
  log: (message: string, color?: string) => void;
}

export async function runWithAutoRestart<TState>(options: AutoRestartOptions<TState>): Promise<void> {
  let currentState = options.initialState;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
    const flag = { value: true };
    try {
      await options.run(currentState, flag);
      return;
    } catch (err: any) {
      flag.value = false;

      if (attempt === options.maxAttempts) {
        options.log(`Bot crashed after ${options.maxAttempts} restart attempts: ${err.message}`, 'red');
        throw err;
      }

      if (options.reloadState) {
        const reloaded = await options.reloadState();
        if (reloaded) {
          currentState = reloaded;
        }
      }

      const cooldown = options.cooldownBaseMs * attempt;
      options.log(`Bot crashed (attempt ${attempt}/${options.maxAttempts}): ${err.message}`, 'red');
      options.log(`Auto-restarting in ${cooldown / 1000}s...`, 'yellow');
      await new Promise(resolve => setTimeout(resolve, cooldown));
    }
  }
}