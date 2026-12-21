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

## Central TikTok LIVE — presentes acionam o placar ilustrativo

**Endereços:** `/admin/live` (configuração) e `/live` (overlay 9:16 para OBS/TikTok LIVE Studio).

O conector recebe eventos de **presentes reais**, registra a identidade e o custo em moedas do catálogo e atualiza automaticamente o **valor ilustrativo** e o **cronômetro** da rodada. Não é necessário digitar `!lance`: o serviço deixou de escutar comentários para disparar interações. **Este mecanismo é exclusivamente visual, não arremata, vende, entrega nem atribui produto a ninguém.** A imagem do produto no overlay é ilustrativa.

### Funcionamento

1. No painel, selecione o produto e o @perfil TikTok e salve as configurações. Ao conectar a uma sala nova, o início automático (habilitado por padrão) cria uma abertura de **5 minutos**. Reconectar à mesma sala não inicia outra rodada.
2. Na tabela **Regras por moedas**, defina para cada custo **unitário** do presente: a quantidade de moedas, o incremento do valor ilustrativo em centavos e os segundos por unidade. A identificação é **por moedas, não pelo nome**. Exemplo: 5 moedas → 7 centavos e 3 segundos; combo de 2 unidades → 14 centavos e 6 segundos.
3. Durante a abertura, os presentes encurtam a contagem segundo os segundos da regra. Se reduzirem a contagem a zero, começa imediatamente a rodada, com a duração inicial configurada.
4. Durante a rodada, os presentes **somam** os centavos configurados ao valor ilustrativo e **estendem** o relógio pelos segundos configurados, sem ultrapassar **5 minutos restantes**. O painel mostra o último remetente que participou da rodada, sem declaração de ganhador.
5. Presentes sem regra específica usam a taxa padrão de centavos por moeda e **1 segundo por unidade**. Se o custo de catálogo for desconhecido ou zero, o presente é exibido no histórico mas não altera a dinâmica.
6. Presentes em sequência (streak/combo) são contabilizados no evento final para evitar repetição. O sistema usa chave única por evento e transação do SQLite para atualizar histórico e relógio juntos. A conexão WebSocket atualiza o overlay; a página também consulta periodicamente o servidor.
7. Ao perder a conexão ou reiniciar o processo, a rodada é pausada para evitar extensão descontrolada e precisa ser retomada pelo painel. Quando o cronômetro chega a zero, a rodada visual termina **sem adjudicação de bem ou prêmio**.

A conversão em reais é **manual e ilustrativa**; moedas de catálogo não são receita líquida do TikTok. As regras alteradas durante uma rodada valem para os **eventos novos**, sem recalcular o placar passado. O somatório informativo de todos os presentes da sala é calculado separadamente.

A seção `/live?mode=demo` permanece um simulador isolado, sem participar da rodada real. Os robôs do sistema antigo só existem em simulações identificadas e nunca participam desta integração de presentes.

### Programação contínua de produtos

A nova seção **Programação automática da LIVE** em `/admin/live` permite criar uma fila de até 50 produtos cadastrados, arrastar para reordenar ou usar os botões de subir/descer (também acessíveis no celular), adicionar e retirar produtos, salvar a ordem e habilitar repetição da fila.

**Como configurar:** cadastre os produtos, adicione-os à fila e salve a ordem; depois ative a programação, configure os tempos (padrões: **300 segundos de apresentação**, **15 segundos de encerramento** e **3 segundos de transição**) e salve a automação. Mantenha a opção de início automático da LIVE ativada. Em uma nova sala TikTok a primeira rodada inicia automaticamente; quando a sala já está conectada, clique em **Iniciar**. A duração inicial da fase com presentes continua configurável em **Rodada visual por presentes TikTok**.

**Fluxo:** apresentação do produto (presentes podem reduzir a contagem), rodada com preço e relógio ilustrativos (presentes configurados), tela de encerramento destacando o **último participante** com nome, avatar, produto, valor e confetes; depois transição visual para o próximo item e novo ciclo. A tela final não declara vencedor de produto nem transfere ou promete prêmio. Se a fila não estiver em repetição, a programação para após o último item.

Os botões **Pausar, Retomar, Pular e Parar** controlam a playlist inteira. É possível editar a ordem enquanto a rodada está no ar; o próximo item segue a fila atualizada. O processamento é persistido no SQLite e controlado pelo servidor, portanto não depende de manter o navegador/painel aberto. Após perda de conexão ou reinício do servidor, a programação fica pausada e deve ser retomada manualmente; a reconexão à mesma sala não zera o cronômetro nem reinicia a fila. Uma nova sala permite iniciar uma nova programação.

O histórico de presentes exibido no overlay ativo é separado **por rodada**; o total de presentes da transmissão continua acumulado pela sala. Presentes enviados durante a tela de encerramento/transição são mantidos no histórico geral, mas não afetam a rodada encerrada nem a seguinte.

**Endpoints administrativos (autenticados):** `PUT /api/admin/live/program/queue` com `{ "product_ids": [1,2,3] }`, `PUT /api/admin/live/program/config` com os campos `enabled`, `repeat_queue`, `opening_seconds`, `reveal_seconds`, `transition_seconds`; e `POST /api/admin/live/program/start|pause|resume|skip|stop`. A API pública `/api/live/public` inclui `program` com fase atual, fila, produto atual e próximo.

### Publicar no CloudPanel / PM2

Faça backup do banco de dados antes de atualizar. A migração SQLite adiciona colunas e **não apaga** dados existentes.

```bash
cd /home/acodes-leilao/htdocs/leilao.acodes.pro
git pull --ff-only origin feat/mobile-cent-auction-mvp
npm install
npm test
npm run build
NODE_ENV=production pm2 restart leilao-centavao --update-env
pm2 save
```

Verifique `DATABASE_PATH`, `PORT=3015` e o proxy Nginx para `/ws`. Configure `TIKTOK_AUTO_CONNECT=1` no `.env` apenas se desejar reconexão automática na inicialização. O conector `tiktok-live-connector` é **não oficial**, pode perder eventos ou mudar sem aviso e não oferece garantia de apuração financeira. A plataforma e a legislação brasileira podem restringir o uso de presentes pagos em leilões ou premiações; a integração visual não substitui um recurso oficial de venda por leilão.

### Verificações

```bash
curl -sS http://127.0.0.1:3015/api/health
pm2 logs leilao-centavao --lines 80
```

O teste `server/live-gift-interaction.test.js` cobre presentes e regras por moedas. O teste `server/live-program.test.js` cobre fila, alternância de produto, encerramento, repetição, pausa e avanço. GitHub Actions executa os testes e o build em cada push da branch. A recepção ao vivo de eventos da plataforma exige teste manual com uma LIVE real.
