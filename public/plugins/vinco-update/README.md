# Vinco Atualização

Procura uma versão nova do Vinco no GitHub e atualiza com um clique, sem abrir o terminal.

Vem com o Vinco e atualiza junto com ele.

## Como usar

1. Abra **Configurações → Plugins**.
2. Ligue o **Vinco Atualização** e clique no nome dele.
3. O modal mostra a **versão instalada**. Clique em **Procurar atualização**.
4. Se houver novidades, aparece a lista do que mudou. Clique em **Atualizar agora** e confirme.
5. O painel sai do ar por alguns segundos, a tela mostra "Atualizando o Vinco…" e volta sozinha na versão nova.

## O que ele faz por baixo

1. Busca a versão nova com `git` no endereço do repositório (`origin`), na branch configurada (padrão: `main`).
2. Aplica a versão nova na pasta do Vinco (`git merge --ff-only`).
3. Reconstrói o Vinco com `docker compose up -d --build`.

Tudo isso roda num **container auxiliar** (`vinco-auxiliar-…`), separado do painel. Assim, a reconstrução não é interrompida quando o painel é recriado. O `git` roda com o mesmo usuário dono da pasta do Vinco, para não deixar arquivos que você depois não consiga mexer. O auxiliar se apaga sozinho no fim.

## Requisitos

| Requisito | Por quê |
|---|---|
| O Vinco foi instalado com **git** (pelo instalador com git, ou com `git clone`) | Sem git não há como saber a versão nem buscar a nova. Nesse caso, o plugin avisa para atualizar rodando o instalador de novo. |
| O repositório no GitHub é **público** | O container auxiliar não tem as suas chaves SSH. Endereços `git@github.com:…` são buscados pelo endereço `https://github.com/…` equivalente. |
| **Controle do Docker ligado** (`DOCKER_CONTROL=true` no `.env`, o padrão) | A reconstrução usa o Docker. |

## Quando ele não atualiza (de propósito)

| Situação | O que o plugin diz |
|---|---|
| Há alterações nos arquivos do Vinco na pasta | Não atualiza, para não perder as suas alterações |
| A pasta tem versões que não estão no GitHub | Pede para atualizar pelo git |
| O Vinco já está na versão mais nova | Avisa que está tudo atualizado |
| Não deu para buscar no GitHub | Mostra o endereço usado e o motivo (sem internet, repositório privado…) |

## Ícone ao lado do relógio e app de janela

Esses dois ficam fora do Docker, então a atualização automática não alcança. Quando a versão nova muda algum deles, o plugin avisa **antes** de atualizar. Depois que o Vinco voltar, rode na pasta do Vinco:

```bash
./install.sh
```

O ícone ao lado do relógio só usa o código novo depois de sair e entrar na sessão.

## Permissão

Este plugin usa a permissão `self-update`, que só é dada aos plugins que vêm com o Vinco. Veja [Plugins do Vinco](../README.md).
