# MGCM Fotografia — Novo projeto

Projeto desenvolvido do zero para a MGCM Fotografia. Este repositório é independente de qualquer projeto anterior.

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

## Infraestrutura

A arquitetura será definida para um projeto novo na Cloudflare, com armazenamento de arquivos separado do código. Não reutilizar credenciais, bancos, buckets, configurações ou dados de projetos anteriores. Segredos devem existir somente em variáveis protegidas, nunca no repositório.

## Regras do projeto

- Não copiar código, fotos, álbuns, banco de dados ou configurações de projetos anteriores.
- Não incluir credenciais ou dados pessoais reais no Git.
- Testar cada etapa antes de avançar para a próxima.
- Manter a identidade visual provisória até receber a logomarca, para então ajustar a paleta de cores.
