# Vinco Docker

Mostra o projeto do próprio Vinco na lista do Docker.

Por padrão, o Vinco **não mostra o próprio projeto** na lista do Docker: assim ninguém desliga o painel sem querer. Este plugin traz de volta o projeto do Vinco, do jeito que você escolher.

Vem com o Vinco e atualiza junto com ele.

## Como usar

1. Abra **Configurações → Plugins**.
2. Ligue o **Vinco Docker**.
3. Clique no nome do plugin para escolher o modo.

## Modos

| Modo | O que aparece | Ações disponíveis |
|---|---|---|
| **Plugin desligado** (padrão do Vinco) | Nada: o projeto do Vinco fica escondido | Nenhuma |
| **Simplificado** | O projeto, marcado como "este painel" | Ver logs e Renomear |
| **Completo** | O projeto, igual a qualquer outro | Todas: subir, subir com build, reiniciar, parar, derrubar, atualizar imagens, ver logs, renomear |

A escolha vale para o painel inteiro: a lista do Docker, os contadores e o ícone ao lado do relógio.

O projeto aparece com o nome **Vinco · Painel de Serviços**, e não com o nome da pasta onde o Vinco foi instalado. Para trocar o nome, use **Renomear…** no menu do projeto.

## Modo completo: o que esperar

O modo completo deixa o Vinco controlar a si mesmo, e **o projeto pode quebrar**. Antes de cada ação no próprio Vinco, o painel pede confirmação e explica o que vai acontecer.

| Ação | O que acontece |
|---|---|
| **Reiniciar** | O painel sai do ar por alguns segundos. A tela mostra "Reiniciando o Vinco…" e volta sozinha. |
| **Subir com build** / **Subir** | O painel é recriado. A tela mostra o aviso e volta sozinha quando ele estiver no ar. |
| **Atualizar imagens** | Baixa imagens novas, sem recriar o painel. Como a imagem do Vinco é montada no seu computador, normalmente não há nada a baixar. A tela recarrega em seguida. |
| **Parar** / **Derrubar** | O painel **sai do ar e não consegue se religar sozinho**. |

Para religar o Vinco depois de parar ou derrubar, rode na pasta do Vinco:

```bash
docker compose up -d
```

Ou rode o instalador de novo.

### Por que reiniciar e subir com build funcionam

Quando o Vinco recria o próprio container, o comando que ele mesmo está executando morreria no meio do caminho, e o painel poderia ficar fora do ar. Para evitar isso, as ações no próprio projeto rodam num **container auxiliar separado** (`vinco-auxiliar-…`). Ele usa a mesma imagem do Vinco, executa o `docker compose`, continua vivo enquanto o painel é recriado e se apaga sozinho no fim.

## Requisitos

- **Controle do Docker ligado**: `DOCKER_CONTROL=true` no `.env` (o padrão).
- Para as ações de projeto (subir, subir com build, derrubar…), a **pasta do Vinco precisa estar dentro da pasta de projetos** (`PROJECTS_DIR` no `.env`). Fora dela, o modo completo ainda permite reiniciar e parar o container.

## Permissão

Este plugin usa a permissão `docker-self`, que só é dada aos plugins que vêm com o Vinco. Veja [Plugins do Vinco](../README.md).
