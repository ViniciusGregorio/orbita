# Órbita na Vercel — preparação

Esta pasta é uma cópia independente do protótipo em `../orbita-login-preparacao`, adaptada para uma função Node da Vercel. Está publicada, mas não está pronta para vendas. As alterações posteriores na origem não são copiadas automaticamente: atualize os módulos e gere novamente `src/assets.mjs` antes de publicar uma nova versão.

O painel `/admin` usa a autenticação do Supabase e encaminha as ações à Edge Function `orbita-admin`. O administrador confere o Pix e informa o e-mail do comprador e o ID fim a fim; o sistema não verifica o pagamento. A permissão administrativa é conferida no servidor, pelo UUID no banco.

## Antes de usar

1. A Vercel está configurada com `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`. Não colocar chave secreta na Vercel nem no navegador.
2. A função Supabase `orbita-admin` está implantada em modo piloto: só permite a concessão e a consulta da referência sintética `E00000000000000000003TESTONLYABC` para `viniciusgr88@gmail.com`; todas as demais concessões e a recuperação estão bloqueadas. O código implantado está em `supabase/functions/orbita-admin/`. Concluir os testes reais de convite, acesso, falhas e recuperação antes de ativar a versão completa para pagamentos.
3. A função SQL de recuperação ainda não foi aplicada; a seção de recuperação do painel não está operacional. Conferir e testar o procedimento antes de ativá-la.
4. Testar na implantação real login do administrador e de cliente, expiração, proteção das rotas e arquivos, convite, redirecionamento, pagamento duplicado e falhas. A emissão de convite com resposta perdida ainda exige procedimento de conciliação. Não receber pagamentos até validar esses fluxos.

Os testes locais podem ser executados com `npm test`; eles usam respostas simuladas e não substituem os testes na Vercel e no Supabase. A sessão não é renovada automaticamente. Dados no navegador não são privados de outras pessoas que usem o mesmo navegador.
