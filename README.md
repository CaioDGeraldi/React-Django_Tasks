# Tarefas

App de tarefas parametrizável, feito com o design system GOOSE. Cada pessoa entra na própria conta e organiza as tarefas em listas dentro do seu espaço pessoal, com situações e campos definidos nos Parâmetros do espaço.

Roda no computador, com SQLite, sem instalar banco.

## O que tem

- Conta: criar, entrar e sair
- Hoje, Importante, Planejado, Todas e Calendário, com as tarefas de todas as listas
- Listas com cor, tarefas com prioridade, vencimento, horário, início, etapas, anotações, local, duração e etiquetas
- Busca em todas as tarefas, sem diferença entre acento e maiúscula
- Parâmetros do espaço: situações da tarefa e campos que aparecem no detalhe
- Aparência: tema claro, escuro ou do sistema, tamanho do texto e visão de cores

## Requisitos

- Python 3.12 ou mais novo
- Node.js 24, com o npm que vem nele
- Acesso ao pacote `@caiodgeraldi/goose`, que é privado

O GOOSE fica no GitHub Packages e só instala com acesso a ele. Crie um token do GitHub com a permissão `read:packages` e guarde-o na variável de ambiente `NODE_AUTH_TOKEN`. O `.npmrc` do projeto lê o token dessa variável; o token nunca entra no repositório.

## Rodar no Windows

No Prompt de Comando, dentro da pasta do projeto:

```bat
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
set NODE_AUTH_TOKEN=<seu token>
npm ci
npm run build
.venv\Scripts\python manage.py migrate
.venv\Scripts\python manage.py seed_demo
.venv\Scripts\python manage.py runserver
```

Abra `http://localhost:8000`. O `seed_demo` cria a conta `demo`, com listas e tarefas espalhadas pelo mês atual, e mostra a senha no terminal. Para conhecer o app do zero, use "Criar conta" na tela de entrada.

O banco fica em `db.sqlite3`. Para recomeçar, apague o arquivo e rode o `migrate` de novo.

## Desenvolver

`npm run watch` recompila a interface a cada mudança; deixe-o num segundo Prompt de Comando, com o `runserver` no primeiro, e recarregue a página.

| Comando                                     | O que faz                                                       |
| ------------------------------------------- | --------------------------------------------------------------- |
| `npm run build`                             | Confere os tipos e compila a interface em `build/`              |
| `npm run typecheck`                         | Confere os tipos                                                |
| `.venv\Scripts\python manage.py test tasks` | Roda as regras do servidor                                      |
| `npx playwright install chromium`           | Baixa o Chromium dos testes no navegador, uma vez               |
| `npm run test:e2e`                          | Confere no navegador o axe, a CSP, o teclado e os erros na tela |

Os testes no navegador sobem o servidor na porta 8002, com um banco próprio que é apagado no fim. Rode `npm run build` antes deles.

## Segurança

A política de conteúdo (CSP) bloqueia script e estilo inline em todas as páginas. Toda alteração é um POST com proteção CSRF, e o servidor confere em cada leitura e escrita se a pessoa participa do espaço.

## Estrutura

```text
config/          configuração do Django
tasks/           modelos, regras, páginas e testes do servidor
tasks/templates/ o HTML base, que carrega a interface compilada
frontend/        interface em React e TypeScript, com o GOOSE
frontend/pages/  uma página por tela, ligada à rota pelo Inertia
e2e/             testes no navegador, com Playwright
```

## Capturas

As telas principais a 1280px. As capturas em 320px, 768px e 1280px, no tema claro e no escuro, estão no pull request #6.

![Hoje, tema claro](https://github.com/user-attachments/assets/2e61c77a-1659-4429-bdb0-2a8f05d192e9)
![Lista com tarefas, tema claro](https://github.com/user-attachments/assets/fc33d2cf-7457-4d87-8613-82cfea9d97b3)
![Detalhe da tarefa, tema claro](https://github.com/user-attachments/assets/ecd20708-b120-47a9-94d4-4aca2de0448e)
![Calendário do mês, tema claro](https://github.com/user-attachments/assets/9e9f7bcf-0f66-492b-a08b-19d1bd14ef3b)
![Parâmetros do espaço, tema claro](https://github.com/user-attachments/assets/96ff8c45-eafc-4442-a74d-0093cecda315)
![Hoje, tema escuro](https://github.com/user-attachments/assets/2173f2b9-d72e-4255-80ea-d8a7b732854f)
