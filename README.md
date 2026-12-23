# MGCM Fotografia — Novo projeto

Projeto desenvolvido do zero para a MGCM Fotografia. O código e os dados do projeto antigo não serão copiados.

## Objetivo

Criar um site institucional de fotografia, portfólio, galerias privadas para clientes e painel administrativo.

## Escopo

- Site institucional em português do Brasil.
- Portfólio com categorias: Feminino, Aniversário, Casamento, Formatura, Colação e Corporativo.
- Painel administrativo protegido para gerenciar conteúdo, portfólio e álbuns.
- Álbuns acessados por link e senha.
- Pré-visualização das fotos e downloads gratuitos de fotos individuais ou do álbum completo.
- Upload em lotes grandes, com progresso, validação de integridade e possibilidade de retomada.
- Miniaturas otimizadas para navegação; arquivos originais preservados para download.
- Cadastro público de fotógrafos, sem conta para o preenchimento. Os dados cadastrais serão privados e acessíveis somente ao proprietário autenticado no painel.
- Reconhecimento facial será uma etapa posterior, depois de estabilizar upload, armazenamento e galeria.

## Privacidade e segurança

O cadastro de fotógrafos poderá conter nome, endereço, CPF, chave Pix, equipamentos e informação sobre softbox. Esses dados não podem ser expostos em páginas públicas, respostas de APIs públicas ou para outros fotógrafos/clientes. O acesso administrativo deverá ser validado no servidor, com proteção contra abuso, validação dos dados e medidas adequadas à LGPD.

## Infraestrutura Cloudflare

- Reutilizar os recursos que já existem na conta Cloudflare do proprietário, após conferir seus nomes, IDs, estado e configurações.
- Bucket R2 existente: `mgcm-fotografia-arquivos`.
- Banco D1 existente: `mgcm-fotografia-db` (ID conferido e configurado no Worker).
- O Worker está configurado para usar o bucket R2 e o banco D1 existentes por bindings nativos. Ainda falta publicar o Worker e executar a migração do novo esquema.
- Não criar buckets ou bancos duplicados, nem apagar ou alterar recursos existentes sem autorização explícita.
- Usar bindings nativos do Cloudflare Worker para acessar o R2 e o D1 sempre que possível; não colocar chaves S3 no código.
- Segredos devem existir somente em variáveis protegidas, nunca no repositório.

## Estado atual

- Estrutura inicial do Worker Cloudflare com Hono.
- Página institucional inicial em `public/`.
- Endpoint de diagnóstico em `/api/health`.
- Configuração de bindings R2 e D1 preenchida com os recursos existentes.
- Migração inicial criada com tabelas `mgcm_*`, isoladas das tabelas antigas. A migração ainda não foi executada no banco remoto.
- Para aplicar a migração depois de revisar: `npm run db:remote`.


### Implementação inicial do cadastro e administração

- API de criação do primeiro administrador, login, logout e sessão protegida.
- Cadastro de fotógrafos com dados pessoais cifrados antes de serem gravados no D1.
- Área administrativa em `/admin/` para consultar e excluir cadastros.
- Formulário público em `/cadastro-fotografo.html`.
- O formulário exige Cloudflare Turnstile. O endpoint permanece indisponível até as chaves serem configuradas.
- As tabelas novas usam prefixo `mgcm_`; tabelas legadas não são consultadas por estas rotas.

Antes de disponibilizar o formulário publicamente, configure os seguintes segredos no Worker (não os coloque no GitHub):

```bash
npx wrangler secret put ADMIN_SETUP_SECRET
npx wrangler secret put PII_ENCRYPTION_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put TURNSTILE_SITE_KEY
```

Crie um widget Turnstile no painel Cloudflare para o domínio definitivo e use a chave secreta e a chave do site correspondentes. Gere `ADMIN_SETUP_SECRET` e `PII_ENCRYPTION_KEY` com valores aleatórios fortes; guarde uma cópia segura da chave de criptografia, pois perder essa chave impede a leitura dos cadastros cifrados.

Depois de configurar os segredos, publique o Worker. Acesse `/admin/`, escolha “Configuração inicial do administrador” e crie a conta com e-mail e senha forte. A chave `ADMIN_SETUP_SECRET` é usada apenas uma vez; remova-a dos segredos do Worker depois de criar o primeiro administrador.

**Ainda pendente antes de produção:** executar a migração D1 após revisar, testar a integração real com R2, adicionar limitação de tentativas de login no Cloudflare, validar os fluxos em ambiente publicado e revisar a política de privacidade/consentimento LGPD. Não inserir dados reais até esses testes terminarem.

## Regras do projeto

- Não copiar código, fotos, álbuns ou dados de projetos anteriores.
- Reutilizar a infraestrutura Cloudflare existente conforme solicitado, sem importar dados do projeto antigo.
- Não incluir credenciais ou dados pessoais reais no Git.
- Testar cada etapa antes de avançar para a próxima.
- Manter a identidade visual provisória até receber a logomarca, para então ajustar a paleta de cores.
