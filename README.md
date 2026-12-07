# PDV Pro

Sistema de Ponto de Venda (frente de caixa, estoque, compras, financeiro e fiscal) em React + Express + PostgreSQL.

## Início rápido (desenvolvimento local)

```bash
npm install
cp .env.example .env      # opcional em dev
npm run dev               # http://localhost:3000
npm run lint && npm test
```

No primeiro acesso o sistema exige o cadastro do **administrador** antes de liberar qualquer tela.
Sem `DATABASE_URL`, os dados ficam em `data/pglite` (disco local).

## Produção

Em produção o servidor **recusa iniciar** sem `APP_SECRET` forte (≥ 32 caracteres).

### Opção A — Docker Compose (app + PostgreSQL)

```bash
export APP_SECRET=$(openssl rand -hex 32)
export POSTGRES_PASSWORD=$(openssl rand -hex 16)
docker compose up -d --build
```

Atrás de HTTPS (recomendado), defina `ALLOW_INSECURE_COOKIE=false`.

### Opção B — Hospedagem gerenciada + banco gerenciado

1. Crie um banco PostgreSQL (Neon, Supabase, Cloud SQL, RDS).
2. Defina `DATABASE_URL` (e `DATABASE_SSL=true` se o provedor exigir) e `APP_SECRET`.
3. `npm run build && npm start`.

> **AI Studio / Cloud Run:** o disco é efêmero. Sem `DATABASE_URL` os dados são perdidos a cada reinício.

## Backups

- Automáticos a cada `BACKUP_INTERVAL_HOURS` (padrão 24 h) em `BACKUP_DIR` (`data/backups`), compactados (`.json.gz`), com checksum SHA-256 e verificação de leitura/integridade logo após gravar.
- Retenção: `BACKUP_RETENTION_DAYS` (14), sempre mantendo os `BACKUP_MIN_KEEP` (7) mais recentes.
- O sistema mostra um alerta aos administradores quando passa de `BACKUP_STALE_HOURS` sem backup.
- API: `GET /api/backup/status`, `GET /api/backup/files`, `POST /api/backup/run`, `GET /api/backup/files/:nome/download`, `POST /api/backup/files/:nome/restore`.
- Restaurar sempre cria antes um backup de segurança (`pre-restore`).
- **Guarde cópias fora do servidor.** Os arquivos contêm dados de clientes e hashes de senha.

## Segurança (resumo)

- API fechada até existir administrador; sessões de 12 h; bloqueio de conta após 5 senhas erradas e de IP após 20 falhas.
- Política de senha: ≥ 8 caracteres, com letra e número; senha definida por outra pessoa é temporária e deve ser trocada no primeiro login.
- Cabeçalhos de segurança, CSP em produção, rate limit por IP, limites de corpo por rota, proteção CSRF por Origin para cookies.
- Logs JSON com `requestId` e redação de campos sensíveis (`LOG_LEVEL`).

Veja `docs/DECISOES.md` para as decisões de arquitetura e `docs/OPERACAO.md` (a ser ampliado nas próximas fases).
