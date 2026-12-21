# Centavão — leilões de centavos (MVP demonstrativo)

Aplicação mobile-first com **interface 9:16 centralizada no desktop**, lances sincronizados pelo servidor, cronômetro, histórico em tempo real, cadastro/login, saldo de fichas **virtuais** e painel administrativo para produtos, leilões e robôs de simulação identificados.

> **IMPORTANTE:** Este repositório implementa exclusivamente uma **demonstração**. Não recebe dinheiro, não vende créditos, não entrega prêmios e não pode ser apresentado como um leilão com valores reais. Os robôs são claramente identificados e limitados ao modo de demonstração. Não use lances artificiais, contadores falsos ou alegações falsas de escassez em leilões pagos.

## Início rápido

Requisitos: Node.js 20+ e ambiente com suporte à compilação de dependências nativas do `better-sqlite3`.

```bash
cp .env.example .env
# Edite ADMIN_EMAIL e ADMIN_PASSWORD no .env (senha com 12+ caracteres).
npm install
npm run dev
```

**Importante:** o Node não lê automaticamente `.env`. Para carregar as variáveis use `node --env-file=.env` ao iniciar o servidor, ou exporte-as no ambiente. Exemplo para desenvolvimento:

```bash
# Terminal 1
node --env-file=.env --watch server/index.js
# Terminal 2
npm run dev:web
```

Acesse **http://localhost:5173**. API: **http://localhost:3001**.

Produção (com as variáveis já exportadas):

```bash
npm run build
NODE_ENV=production npm start
```

A aplicação serve os arquivos compilados pelo Express na mesma origem. Use HTTPS, um segredo de administrador forte e **um volume persistente** para `DATABASE_PATH`. O banco SQLite foi pensado para execução em **uma instância** de servidor. Para escala horizontal, migre para um banco central com controle de concorrência e um serviço único de cronômetro.

## O que funciona

- Cadastro e login com senha derivada via scrypt, sessão aleatória protegida por cookie `HttpOnly`, `SameSite=Strict`, expiração de 7 dias.
- Home, lista de leilões, página de produto, histórico, contador regressivo e lance com incremento configurável.
- Um lance humano consome fichas virtuais e redefine a contagem regressiva a partir do horário do servidor.
- Lances em transação de banco de dados; vencedor humano identificado ao final se tiver realizado o último lance.
- WebSocket para atualização em tempo real e busca periódica como recuperação.
- Painel do administrador: cadastro de produto com imagem HTTPS, descrição e preço referencial; criação/início/cancelamento de leilão; duração, incremento, custo virtual e máximo de lances.
- Robôs **visivelmente identificados como automáticos**: ativação manual, quantidade, intervalo, máximo de lances e teto por preço; somente em demonstrações.
- Ao cancelar um leilão, devolução das fichas virtuais consumidas pelos lances humanos.

## Controles e observações

O primeiro administrador é criado na inicialização somente se `ADMIN_EMAIL` e `ADMIN_PASSWORD` (12+ caracteres) estiverem definidos e não existir outro administrador. Nunca comite seu `.env`.

As contas novas começam com 100 fichas fictícias. Não há reabastecimento, compra de créditos nem integração de pagamento. Todo leilão criado permanece em modo de demonstração (`demo_mode=1`, restrição do banco). O cronômetro de cada leilão é autoridade do servidor, não do navegador.

Os robôs são usados para teste funcional, nunca para criar falsa sensação de concorrência. O sistema não deve ser utilizado comercialmente sem projeto adicional de pagamentos, antifraude, segurança, disponibilidade, tratamento de dados, transparência ao consumidor e revisão jurídica aplicável no Brasil.

## Stack

React + Vite + CSS responsivo, Node.js + Express + WebSocket (`ws`) e SQLite (`better-sqlite3`).