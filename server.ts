import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { assertProductionConfig } from './server/utils/env';
import { securityHeaders } from './server/middleware/security';

interface ServerRuntimeModule {
  createApp: (
    ctx: Awaited<ReturnType<ServerRuntimeModule['getDatabase']>>,
    options?: { serveStatic?: boolean; distDir?: string }
  ) => Express;
  getDatabase: (dataDir?: string) => Promise<unknown>;
  closeActiveDatabase: () => Promise<void>;
  startBackupScheduler: (ctx: Awaited<ReturnType<ServerRuntimeModule['getDatabase']>>) => () => void;
}

function parseCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const matched = process.argv.find((arg) => arg.startsWith(prefix));
  return matched ? matched.slice(prefix.length) : undefined;
}

const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(parseCliArg('--port') ?? process.env.PORT ?? 3000);
const HOST = parseCliArg('--host') ?? process.env.HOST ?? '0.0.0.0';

async function loadRuntime(): Promise<ServerRuntimeModule> {
  const bundledPath = path.resolve(process.cwd(), 'dist', 'server.mjs');
  if (isProduction && fs.existsSync(bundledPath)) {
    return (await import(bundledPath)) as ServerRuntimeModule;
  }
  const tsPath = path.resolve(process.cwd(), 'server', 'runtime.ts');
  return (await import(tsPath)) as ServerRuntimeModule;
}

async function startServer() {
  // Em produção, aborta com mensagem clara se APP_SECRET estiver ausente/fraco.
  assertProductionConfig();

  const rootApp = express();
  rootApp.disable('x-powered-by');
  rootApp.use(securityHeaders());
  if (isProduction) rootApp.set('trust proxy', process.env.TRUST_PROXY ? process.env.TRUST_PROXY : 1);

  let runtimeModule: ServerRuntimeModule | null = null;
  let stopBackupScheduler: (() => void) | null = null;
  let apiApp: Express | null = null;
  let initError: unknown = null;

  const initPromise = (async () => {
    try {
      const mod = await loadRuntime();
      runtimeModule = mod;
      const ctx = await mod.getDatabase();
      apiApp = mod.createApp(ctx, { serveStatic: false });
      stopBackupScheduler = mod.startBackupScheduler(ctx);
    } catch (err) {
      initError = err;
      console.error('[PDV Pessoal] Erro ao inicializar banco/API:', err);
      throw err;
    }
  })();

  rootApp.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      try {
        await initPromise;
        if (!apiApp) {
          res.status(500).json({
            error: { code: 'SERVER_NOT_READY', message: 'API não inicializada.' },
          });
          return;
        }
        apiApp(req, res, next);
        return;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : initError instanceof Error ? initError.message : 'Erro ao iniciar banco de dados.';
        res.status(500).json({
          error: { code: 'DB_INIT_FAILED', message },
        });
        return;
      }
    }
    next();
  });

  let viteClose: (() => Promise<void>) | null = null;

  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      rootApp.use(express.static(distDir));
      rootApp.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    rootApp.use(vite.middlewares);
    viteClose = () => vite.close();
  }

  const server = await new Promise<ReturnType<typeof rootApp.listen>>((resolve, reject) => {
    const srv = rootApp.listen(PORT, HOST, () => resolve(srv));
    srv.on('error', reject);
  });

  console.log(
    `[PDV Pessoal] Servidor ${isProduction ? 'produção' : 'dev'} escutando em http://${HOST}:${PORT}`
  );

  // Trigger DB initialization immediately on boot rather than waiting for first request
  void initPromise.catch(() => {});

  const shutdown = async () => {
    try {
      stopBackupScheduler?.();
      if (viteClose) {
        await viteClose();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (runtimeModule) {
        await runtimeModule.closeActiveDatabase();
      }
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[PDV Pessoal] Falha fatal ao iniciar servidor:', err);
  process.exit(1);
});
