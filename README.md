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

O servidor carrega automaticamente as variáveis do `.env` com `dotenv`.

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

## Central TikTok LIVE — escuta de presentes, painel e overlay

**Rotas:** `/admin/live` (painel), `/live` (overlay real 9:16 para OBS / TikTok LIVE Studio) e `/live?mode=demo` (demonstração explicitamente identificada).

**IMPORTANTE — separação obrigatória:** o conector observa presentes reais como eventos informativos. Esses presentes **não compram lances**, não alteram relógios, não modificam preços e não determinam vencedores. Um simulador **gratuito, explicitamente identificado** possui seu próprio cronômetro e placar fictício. Não há compra de fichas, sorteio ou entrega de produtos por presentes.

### Funcionalidades

- Conecta a um perfil `@usuario` que **já esteja fazendo LIVE**; recebe nome/`@handle`, avatar, presente, quantidade e horário.
- Histórico persistente em SQLite, proteção por chave única contra replay do mesmo presente; combos são contabilizados após o evento final (`repeatEnd`) para evitar duplicação.
- Status de conexão, reconexão exponencial até 60 segundos, envio por WebSocket para overlay e painel e fallback por atualização periódica.
- Abertura de cinco minutos por sala real, sem aceleração por presentes; cronômetro persistente de demonstração, com regras próprias e eventos isolados. O simulador utiliza participantes genéricos; nenhum dado real pode ser reenviado como evento fictício.
- Produto reutilizado do cadastro existente, upload de imagem JPG/PNG/WEBP até 3 MB e exportação CSV autenticada.
- A identidade e os dados reais dos participantes aparecem nos históricos de presentes observados e comentários explícitos de lance gratuito, separados dos testes.

### Instalação no servidor CloudPanel / PM2

```bash
cd /home/acodes-leilao/htdocs/leilao.acodes.pro
# Confirme estar na branch feat/mobile-cent-auction-mvp
# Faça backup do banco de dados antes da atualização.
git pull origin feat/mobile-cent-auction-mvp
npm install
npm run build
NODE_ENV=production pm2 restart leilao-centavao --update-env
pm2 save
```

Mantenha `PORT=3015` no `.env` conforme seu servidor e `DATABASE_PATH=./data/auction.db`; os uploads são persistidos em `UPLOAD_DIR=./data/uploads` (incluído no `.gitignore` via `data/`). O Node carrega `.env` por `dotenv/config`. Para reconectar ao mesmo perfil após reinícios, adicione `TIKTOK_AUTO_CONNECT=1` ao `.env` (o padrão é **0**, conexão somente manual). Opcionalmente defina `TIKTOK_EULER_API_KEY` para o serviço de assinatura do conector, se necessário; nunca exponha a chave no frontend. Não use credenciais/cookies da conta TikTok nesse protótipo.

Na configuração do CloudPanel, mantenha Nginx fazendo proxy para `127.0.0.1:3015`, inclusive as conexões WebSocket `/ws` (`Upgrade` e `Connection`). A rota `/live` é uma **página HTML**, não um WebSocket. Em ambiente de desenvolvimento, o Vite faz proxy de `/api` e `/ws`.

Após atualizar:
1. Abra `/admin/live`, selecione ou cadastre um produto (nome, foto, preço de referência opcional).
2. Digite o perfil TikTok e clique em **Salvar e conectar**. Mesmo sem LIVE ativa, o conector tenta novamente automaticamente.
3. Adicione `/live` como fonte de navegador com resolução **1080×1920**. O fundo natalino, a imagem HERO com degradê, a neve nas bordas dos painéis e o histórico cabem neste quadro. Para som use `/live?sound=1`; alguns navegadores/Live Studio exigem interação ou acesso ao áudio da fonte. Use `&controls=1` para exibir o botão de som durante ensaio.
4. Na seção **Lances gratuitos na LIVE**, informe o valor inicial e incremento em centavos (1 = R$ 0,01), tempo inicial/acréscimo e limite de lances. Salve a configuração e mantenha **Iniciar automaticamente ao conectar uma nova LIVE** ativado (padrão). Uma nova sala identificada inicia uma única rodada automaticamente se houver produto selecionado. Também é possível clicar em **Iniciar rodada** manualmente. Uma rodada pausada, encerrada ou cancelada da mesma sala não é reiniciada por reconexão. O cronômetro de abertura aguarda o fim dos cinco minutos contados da primeira conexão da sala, caso ainda esteja dentro dessa janela. Se a abertura já tiver terminado, começa a fase de lances diretamente. Informe no chat que o comando `!lance` registra uma oferta indicativa gratuita e não vinculante, sem cobrança ou prêmio automático. O overlay real passa a mostrar valor em R$, relógio, nome/foto do último participante e histórico combinado com presentes informativos. Só comentários únicos com ID verificável são aceitos; cada usuário tem intervalo mínimo de três segundos. O incremento estende o prazo até cinco minutos restantes e o limite de lances encerra a rodada. Se a conexão cair ou o servidor reiniciar, a rodada pausa e exige retomada manual. Presentes não alteram nenhum desses valores ou relógios. O painel também permite configurar centavos ilustrativos por unidade de catálogo (padrão 1); também permite regras opcionais por valor unitário do presente em moedas (sem nome), aplicadas a cada unidade de um combo; os valores sem regra usam a taxa padrão. O overlay real mostra, em um bloco separado, o total convertido dos presentes da sala. É uma conversão manual informativa, não o valor pago ou a receita líquida do TikTok, e nunca altera a oferta, o cronômetro ou a liderança. O histórico de presentes e os maiores presentes permanecem por sala; o CSV de presentes continua preservando eventos anteriores.
5. Para testar uma rodada separada abra `/live?mode=demo`. Configure os presentes virtuais (moedas de catálogo ilustrativas, centavos por unidade e segundos de redução), salve a tabela, inicie a demonstração e pressione **Enviar presente de demonstração** com um participante genérico. Na abertura o presente reduz o tempo; após a abertura, o valor fictício aumenta pelo incremento configurado e o prazo recebe os segundos configurados uma vez por evento aceito (até 5 minutos restantes). O último evento assume a liderança, mesmo se o incremento for menor que o anterior. Não há prêmio. O overlay demonstração exibe o total em R$ e o incremento por evento; o overlay real possui sua própria rodada de ofertas gratuitas por comentário, sem vínculo com presentes. Ao atualizar de uma versão anterior, zere uma rodada antiga para iniciar a nova acumulação a partir de R$ 0,00. Pausar preserva o tempo e resetar inicia um histórico limpo.
6. A migração do SQLite é aditiva; não apague `data/auction.db` nem `data/uploads`. Sessões anteriores à migração permanecem no CSV, mas não aparecem como eventos da nova sala. Faça backup do banco antes da atualização.

### Compatibilidade e riscos

A biblioteca `tiktok-live-connector` versão `^2.6.0` é **não oficial** e depende de infraestrutura de terceiros. O próprio mantenedor afirma que a API de engenharia reversa não oferece garantias de produção. Ela pode falhar, sofrer limitação ou mudar sem aviso. Consulte a **licença AGPL-3.0** do conector e suas obrigações caso ofereça um serviço de rede. Não há garantia de conexão permanente nem de entrega exatamente uma vez de eventos da plataforma. Os valores de catálogo (`catalog_units`) **não equivalem a reais recebidos**. Não use esses eventos para apuração financeira ou adjudicação de bens.

**Política do TikTok Shop:** a política de dezembro de 2026 proíbe que pessoas paguem por uma chance de ganhar um prêmio e exige que leilões em LIVE usem o recurso oficial LIVE Auction. A integração externa aqui fornecida não substitui esse recurso nem é um sistema de venda/leilão homologado.

### Diagnóstico e testes

```bash
npm test
curl -sS http://127.0.0.1:3015/api/health
pm2 logs leilao-centavao --lines 80
```

Os testes verificam também as regras da abertura, a deduplicação no SQLite, acumulação, extensão limitada, liderança do último lance menor, pausa, reset, preservação do relógio real, separação dos canais, identidade, deduplicação e pausa de lances por comentário; testes de conexão com TikTok e ensaios de longa duração dependem de uma LIVE real e **não** estão automatizados.

