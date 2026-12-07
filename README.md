# Doce Lu Bistrô | homologação

Node 24, JavaScript, API Vercel e PostgreSQL. Execute npm ci, npm test e npm start. Abra http://127.0.0.1:3000 e /painel. Sem DATABASE_URL o servidor local usa state.json em processo único. Na Vercel sem banco somente a consulta pública funciona.

Em projeto Supabase dedicado e confirmado, aplique schema.sql uma vez. Configure DATABASE_URL no servidor com conexão TLS ao pool PostgreSQL e acesso à tabela privada. Configure STAFF como lista JSON de objetos com name único, password forte e role (admin, gerente, caixa ou cozinha). Guarde apenas nas variáveis protegidas. Republique na Vercel com preset Other, pasta public e função api/index.js. A primeira gravação inicializa o catálogo. Não use dados reais antes da homologação.

No painel, revise Configurações. open controla abertura manual. hours é informativo. pickup, delivery e schedule vêm desligados. zones associa bairro a centavos. methods contém os nomes dos meios aceitos. Use Dinheiro para conciliação física. tables contém nomes únicos. Revise produtos, complementos e saldos antes da abertura. Habilite som no navegador. Abra um caixa por operador. A mesa abre no primeiro lançamento e fecha no recebimento integral. Valide a divisão proposta com a loja. Permite combinar meios e mover linhas inteiras entre mesas. Falta divisão individual por pessoa ou fração. A pré-conta não recebe valores.

Cartão exige conferência manual. Impressão pelo navegador. Validar papel, driver e conexão antes de instalar agente Windows. Não há emissão fiscal.

Limites de homologação

- Dados em um documento JSON sob bloqueio transacional. Separar tabelas, paginar histórico e testar concorrência e recuperação antes de produção.
- Banco privado bloqueia acesso direto dos clientes. Perfis fixos no servidor, somente admin gerencia a equipe. Faltam Supabase Auth, permissões granulares no banco, limitação de tentativas e sessões com expiração.
- Configuração e grupos usam JSON. Fotos por URL. Faltam gestão independente de categorias e preferências de impressora.
- Atualização do painel a cada oito segundos pode aguardar fechamento do formulário. Validar alertas físicos, agendamento, impressão e pagamentos. Não há aprovação automática.
- Para repetir o teste Chromium Linux use servidor isolado com loja fechada e operador Teste admin cuja senha seja TEST_PASS. Execute node browser.mjs. O teste lança pedido local.

Em Configurações → Equipe, o administrador cadastra operadores com senha individual e pode desativá-los. A conta inicial continua nas variáveis. Para upload, crie bucket público docelu restrito a WebP, sem escrita pública, e defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY somente no servidor. Teste o envio antes de operar. A reimportação exige os mesmos 86 nomes, ordem e referências. Confira diferenças antes de confirmar, pois pode restaurar fotos e preços originais.
