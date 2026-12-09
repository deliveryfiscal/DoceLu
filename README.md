# Doce Lu Bistrô | homologação

Node 24, JavaScript, API Vercel e PostgreSQL. Execute npm ci, npm test e npm start. Abra http://127.0.0.1:3000 e /painel. Sem DATABASE_URL o servidor local usa state.json em processo único. Na Vercel sem banco somente a consulta pública funciona.

Em projeto Supabase dedicado e confirmado, aplique schema.sql uma vez. Configure DATABASE_URL no servidor com conexão TLS ao pool PostgreSQL e acesso à tabela privada. Configure STAFF como lista JSON de objetos com name único, password forte e role (admin, gerente, caixa ou cozinha). Guarde apenas nas variáveis protegidas. Republique na Vercel com preset Other, pasta public e função api/index.js. A primeira gravação inicializa o catálogo. Não use dados reais antes da homologação.

No painel, revise Configurações. open controla abertura manual. hours é informativo. pickup, delivery e schedule vêm desligados. zones associa bairro a centavos. methods contém os nomes dos meios aceitos. Use Dinheiro para conciliação física. tables contém nomes únicos. Revise produtos, complementos e saldos antes da abertura. Habilite som no navegador. Abra um caixa por operador. A mesa abre no primeiro lançamento e fecha no recebimento integral. Valide a divisão proposta com a loja. Permite combinar meios e mover linhas inteiras entre mesas. Falta divisão individual por pessoa ou fração. A pré-conta não recebe valores.

Cartão exige conferência manual. Impressão pelo navegador. Validar papel, driver e conexão antes de instalar agente Windows. Não há emissão fiscal.

Limites de homologação

- Dados em um documento JSON sob bloqueio transacional. Separar tabelas, paginar histórico e testar concorrência e recuperação antes de produção.
- Banco privado bloqueia acesso direto dos clientes. Perfis fixos no servidor, somente admin gerencia a equipe. Sessão por cookie assinado com expiração e limite de tentativas compartilhado no banco (ver abaixo). Faltam Supabase Auth e permissões granulares no banco.
- Configuração e grupos usam JSON. Fotos por URL. Faltam gestão independente de categorias e preferências de impressora.
- Atualização do painel a cada oito segundos pode aguardar fechamento do formulário. Validar alertas físicos, agendamento, impressão e pagamentos. Não há aprovação automática.
- Para repetir o teste Chromium Linux use servidor isolado com loja fechada e operador Teste admin cuja senha seja TEST_PASS. Execute node browser.mjs. O teste lança pedido local.

Em Configurações → Equipe, o administrador cadastra operadores com senha individual e pode desativá-los. A conta inicial continua nas variáveis. Para upload, crie bucket público docelu restrito a WebP, sem escrita pública, e defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY somente no servidor. Teste o envio antes de operar. A reimportação exige os mesmos 86 nomes, ordem e referências. Confira diferenças antes de confirmar, pois pode restaurar fotos e preços originais.

## Implantação atual na Vercel

A produção usa remote.js com SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e DOCE_SYNC_SECRET restritos ao servidor. Este modo tem precedência sobre DATABASE_URL. O banco mantém um documento de operação privado com controle de revisão para impedir sobrescrita concorrente. Fotos novas ficam em doce_private.photos e são servidas pela API. As fotos iniciais estão no Git. A consulta do cardápio lê apenas configuração, catálogo e revisão.

Após rev.sql, aplique archive.sql uma vez (idempotente; mantém o hash do segredo existente). Ele cria orders_archive, log_archive, cash_archive e login_attempts e recria doce_sync com histórico e limite de tentativas. Cada gravação move para o arquivo, na mesma transação, pedidos encerrados (Finalizado ou Cancelado) e caixas fechados com mais de 1 dia, e auditoria antiga (preservando as 200 entradas mais recentes). Pedidos em andamento ficam sempre no documento. Relatórios, Auditoria, Pedidos de datas passadas e o histórico do cliente consultam documento e arquivo juntos (até 400 dias por consulta). O acompanhamento do cliente continua funcionando para pedidos arquivados e a numeração continua sequencial.

Após tracking.sql, aplique rev.sql uma vez (somente acrescenta a consulta leve de revisão usada pela atualização automática; sem ele o painel continua funcionando, relendo o documento completo).

Primeiro acesso do proprietário: no SQL Editor do projeto dedicado execute apenas SELECT codigo FROM doce_private.primeiro_acesso; e use o resultado em /painel → Primeiro acesso. Escolha usuário e senha próprios. A transação consome o código uma única vez. Não compartilhe o código. O login da equipe é independente da senha Supabase. Gerencie operadores em Configurações → Equipe.

Para reproduzir em outro projeto vazio, substitua HASH_PLACEHOLDER no modelo remote.sql.template pelo SHA-256 hexadecimal de um segredo aleatório de 32 bytes codificado em hexadecimal (calcule sobre o texto). Execute o modelo e inicialize a linha 1 com o JSON de initial() de engine.js. Nunca aplique novamente sobre a base existente. schema.sql corresponde somente ao modo alternativo de conexão direta.

## Regras operacionais revisadas na auditoria

- Pedidos simultâneos são reaplicados automaticamente no servidor; o segundo comprador do último item recebe "Estoque insuficiente".
- Status, recebimento, caixa e clientes não exigem a tela atualizada; produtos, estoque, configurações, equipe e transferência continuam protegidos contra sobrescrita.
- Pedido de balcão, retirada ou entrega pago antes do preparo continua na fila da cozinha até ser marcado Pronto e Finalizado. Mesa fecha no recebimento. Pedido pago não é cancelado pelo painel (estorno é manual).
- Limites: nome 80, telefone 25, endereço 200, observação 200 caracteres, 60 linhas por pedido e 999 unidades por linha.
- O administrador não pode desativar nem rebaixar o próprio acesso.
- Sessão do painel: cookie doce_session HttpOnly, SameSite=Strict, Secure na Vercel, caminho /api, validade de 12 horas, assinado com HMAC (SESSION_SECRET ou, na falta, DOCE_SYNC_SECRET). Usuário e senha não ficam no navegador. Trocar a senha ou desativar o operador encerra as sessões dele. Sair apaga o cookie. A vitrine nunca usa a sessão.
- Tentativas de login: 5 erros por usuário e endereço IP em 15 minutos bloqueiam por 15 minutos; 30 erros por usuário ou por IP também bloqueiam. A contagem fica em doce_private.login_attempts, compartilhada por todas as instâncias da Vercel. Login correto zera o contador do usuário naquele IP.
- A função da API roda em gru1 (São Paulo), mesma região do banco (vercel.json). Conflitos de gravação simultânea são repetidos automaticamente por até 8 segundos.
- O som de pedido novo toca mesmo com formulário aberto ou campo em digitação; o título da aba mostra "● Novo pedido" até a tela atualizar.
- Erros internos não exibidos ao usuário ficam nos logs da função na Vercel (sem o corpo da requisição).
- Capacidade medida em ambiente isolado (documento ativo estável em cerca de 0,4 MB com 1 mil a 20 mil pedidos no histórico): 5 operadores e pedidos do site por 30 s sem falhas. Rajadas de dezenas de gravações no mesmo segundo ainda podem pedir para refazer a operação.
- Testes: npm test (motor, sessão, arquivo e regressões da auditoria).
