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

## Regras do projeto

- Não copiar código, fotos, álbuns ou dados de projetos anteriores.
- Reutilizar a infraestrutura Cloudflare existente conforme solicitado, sem importar dados do projeto antigo.
- Não incluir credenciais ou dados pessoais reais no Git.
- Testar cada etapa antes de avançar para a próxima.
- Manter a identidade visual provisória até receber a logomarca, para então ajustar a paleta de cores.
