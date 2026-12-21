# Tarefas

App de tarefas parametrizável, feito com o design system GOOSE. Cada pessoa entra na própria conta e organiza as tarefas do seu espaço pessoal, com listas, situações e campos definidos nos Parâmetros do espaço. Cada módulo é um item do menu, criar é por um botão que abre um modal, e a tabela leva à página do item.

Roda no computador, com SQLite, sem instalar banco.

## O que tem

- Conta: criar, entrar e sair
- Início: atrasadas, as que vencem hoje e as importantes
- Tarefas: tabela e calendário do mês, com busca sem diferença entre acento e maiúscula e filtros por lista, situação, prioridade e vencimento
- Página da tarefa: detalhes, datas, anotações, local, duração, etiquetas e etapas, cada grupo com o próprio "Editar"
- Parâmetros do espaço: situações e a ordem delas, listas com cor e campos da tarefa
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

![Início, tema claro](https://github.com/user-attachments/assets/9dc1bbda-2dba-470a-ba5e-2534b461d2ed)
![Tarefas em tabela, tema claro](https://github.com/user-attachments/assets/0e0641a1-e0f0-4551-96f7-c7ca1a7d84e3)
![Página da tarefa, tema claro](https://github.com/user-attachments/assets/282a28dc-4d71-43ff-aad9-b01ed777c931)
![Tarefas no calendário, tema claro](https://github.com/user-attachments/assets/6e21f2f7-3af2-4cf4-898d-632dd8005994)
![Parâmetros do espaço, tema claro](https://github.com/user-attachments/assets/f1c93b4e-4855-411a-b553-7a757c86046c)
![Início, tema escuro](https://github.com/user-attachments/assets/a15a9c12-512f-47f7-905d-6e89d12c6284)
