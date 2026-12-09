---
title: '12 fatores: build, release, run e um caminho de volta'
date: 2026-12-14
description: 'Fator V da série Doze fatores na prática: por que transformar código num app rodando leva três etapas separadas, e como isso faz do rollback uma operação de uma linha, em PHP puro.'
translationKey: twelve-factor-build-release-run
series: ['Doze fatores na prática']
series_weight: 5
tags: ['Arquitetura', 'PHP']
---

Um deploy dá errado numa sexta à noite. O time quer voltar para a versão que estava no ar de manhã. Aí vem a pergunta incômoda: onde está essa versão? A pasta do servidor é o resultado de um `git pull`, de um `composer install` que rodou em algum momento e de uma correção rápida que alguém editou na mão semana passada. "A versão da manhã" não é algo que dá para apontar. É uma lembrança.

Este é o quinto artigo da série **Doze fatores na prática**. O [primeiro](/pt-br/posts/twelve-factor-codebase/) tratou do fator I, base de código. O [segundo](/pt-br/posts/twelve-factor-dependencies/) tratou do fator II, dependências. O [terceiro](/pt-br/posts/twelve-factor-config/) tratou do fator III, configuração. O [quarto](/pt-br/posts/twelve-factor-backing-services/) tratou do fator IV, serviços de apoio, e mostrou como trocar um banco mudando só uma URL. Agora é a vez do fator V, **build, release, run**: por que colocar um app em produção deve acontecer em três etapas separadas, e como isso dá um caminho de volta de verdade.

## Antes de começar: cinco palavras

- **Build:** a etapa que transforma o código em algo pronto para rodar. Em PHP, significa instalar as dependências e preparar os arquivos (por exemplo, compilar a folha de estilo). O resultado também é chamado de build.
- **Release:** um build mais a configuração de um deploy. É um pacote completo, pronto para iniciar.
- **Run:** iniciar os processos do app a partir de uma release.
- **Rollback:** voltar para uma release anterior.
- **Imutável:** algo que não pode ser alterado depois de criado. Para mudar, você cria um novo.

## O que o fator V diz

O texto original diz que o código vira um deploy rodando em **três etapas**:

1. A **etapa de build** converte o código, num commit específico, num pacote executável: busca as dependências e compila o que precisa ser compilado.
2. A **etapa de release** pega esse build e combina com a configuração do deploy. O resultado tem os dois e está pronto para rodar na hora.
3. A **etapa de run** inicia os processos do app a partir de uma release escolhida.

O fator pede uma **separação estrita** entre elas. Uma consequência direta é que deve ser impossível mudar o código com o app rodando, porque não existe caminho para devolver essa mudança à etapa de build.

O texto original acrescenta mais duas regras. Primeiro, toda release tem um **ID único**, como um timestamp ou um número tipo `v100`. Segundo, as releases são um **livro-razão só de acréscimo** (uma lista onde você só adiciona linhas novas): uma release não pode ser alterada depois de criada, e qualquer mudança cria outra. O texto também diz que a etapa de run deve ter o mínimo de peças possível, porque ela pode acontecer de madrugada, depois de um reboot do servidor, sem ninguém do time por perto. O build pode ser complicado, porque tem um desenvolvedor olhando.

Uma analogia ajuda. Pense numa marmita congelada. A fábrica cozinha (build). Antes de enviar, alguém coloca no pacote o sachê de molho certo para aquele cliente (release: comida mais molho). O cliente esquenta e come (run). Ninguém cozinha na cozinha do cliente. E se a marmita de hoje estragou, o cliente não espera a fábrica cozinhar de novo: pega a caixa de ontem, que ainda está no freezer.

![Diagrama: quatro caixas em fila. Uma caixa de código (um commit) aponta para 1. build (instalar, compilar), depois 2. release (build mais configuração), depois 3. run (iniciar processos). Uma caixa de configuração, que muda a cada deploy, aponta para a etapa de release. Notas sob as etapas: o build é lento e pode falhar, mas alguém acompanha; a release nunca muda depois de criada; o run tem o mínimo de peças possível](/images/posts/twelve-factor-build-release-run/stages-pt.svg)

## O jeito misturado, e o que dá errado

Um jeito muito comum de fazer deploy de PHP é entrar no servidor e rodar alguns comandos dentro da pasta no ar:

```bash
cd /var/www/app
git pull
composer install --no-dev
sudo systemctl restart php-fpm
```

Funciona, e num projeto pequeno pode funcionar por anos. Mas as três etapas ficam misturadas na mesma pasta, ao mesmo tempo, na máquina que atende os usuários:

| O que acontece | Onde acontece | O problema |
| --- | --- | --- |
| Download das dependências (build) | No servidor de produção | Se o registro de pacotes estiver fora do ar, o deploy falha. Se estiver fora no restart da madrugada, o app não volta |
| Configuração ao lado do código (release) | Num arquivo que só existe naquele servidor | Não há registro de qual configuração foi com qual código |
| Correção rápida editada no lugar (código) | Na pasta no ar | O próximo `git pull` pode se recusar a rodar ou apagar a correção, e ninguém sabe o que realmente está rodando |
| Voltar atrás (rollback) | `git checkout`, depois `composer install` de novo | É um build novo, feito sob pressão |

O laboratório deste artigo testou cada um desses pontos. Antes dos resultados, vamos ao laboratório.

## O laboratório: uma ferramenta de deploy pequena em PHP puro

O laboratório tem um app PHP minúsculo e uma ferramenta de linha de comando, a `ship`, também em PHP puro. Sem framework e sem Laravel. O app tem seu próprio histórico no Git, com três commits:

```text
cb994cc v1: hello and price with tax
4e7f292 v2: add /discount
743cad6 v3: change return type of withTax (bug)
```

O terceiro commit tem um bug de propósito, para testar o caminho de volta. O app tem uma dependência, o [ramsey/uuid](https://github.com/ramsey/uuid) (uma biblioteca que gera IDs únicos), instalada pelo [Composer](https://getcomposer.org/) (o gerenciador de dependências do PHP). O `composer.lock` dele está no repositório, como o fator II pediu.

A ferramenta tem um comando por etapa:

```text
ship build <commit>             código -> build
ship release <commit> <config>  build + configuração -> release
ship activate <release>         aponta o "current" para uma release
ship rollback                   aponta o "current" para a release anterior
ship run                        inicia o app a partir do "current"
ship verify                     confere se as releases não foram alteradas
```

Tudo rodou com o [servidor embutido do PHP](https://www.php.net/manual/pt_BR/features.commandline.webserver.php) (um servidor web pequeno que vem com o PHP) e sem Docker. É uma ferramenta didática. Ela mostra a ideia, e não substitui uma ferramenta de deploy de verdade.

## Etapa 1: build

O primeiro teste rodou o build do primeiro commit:

```text
$ bin/ship build cb994cc
built cb994cc in 0.4s, 199 files, tree ec3d6b9fea27
```

Por dentro, o build faz o que o fator diz: exporta o código daquele commit exato com `git archive`, roda `composer install --no-dev --classmap-authoritative` (só as dependências de produção, com um autoloader rápido e fixo) e compila a folha de estilo. A "compilação" é simples: o laboratório remove comentários e espaços e coloca uma impressão digital do conteúdo no nome do arquivo, como `app.ee2c7972.css`. O build anota o que fez:

```text
$ cat builds/cb994cc/build.json
{
    "commit": "cb994cc",
    "css": "/assets/app.ee2c7972.css",
    "tree_hash": "ec3d6b9fea270ec87b8ef4f1d9ab1eacced0d901b22c65bbc72fc299c77927b1"
}
```

O `tree_hash` é uma impressão digital única dos 199 arquivos. O teste conferiu duas coisas:

**O build é somente leitura.** A ferramenta tira a permissão de escrita de todos os arquivos. Tentar editar um deles foi recusado:

```text
$ echo '// hotfix' >> builds/cb994cc/src/Pricing.php
bash: line 1: builds/cb994cc/src/Pricing.php: Permission denied
```

**O mesmo commit dá o mesmo build.** O teste moveu o build para outro lugar, construiu o mesmo commit do zero e comparou as duas pastas com `diff -r`:

```text
$ diff -r /tmp/old-build-cb994cc builds/cb994cc && echo 'identical: no differing files'
identical: no differing files
```

Isso só funciona por causa do fator II. Sem o `composer.lock` no repositório, as dependências poderiam mudar entre dois builds do mesmo commit.

## Etapa 2: release

O build não sabe nada sobre produção. A release é onde a configuração entra. O teste criou a primeira release juntando o build com o arquivo de configuração de produção do fator III:

```text
$ cat config/prod.env
APP_NAME=shop
GREETING=hello from prod

$ bin/ship release cb994cc config/prod.env
created v1 = build cb994cc + prod.env

$ ls releases/v1
build
config.env
release.json
```

Uma release é uma pasta com uma **cópia** do build, uma cópia da configuração e um arquivo pequeno com a identidade dela. O ID é um número que só cresce (`v1`, `v2`, ...), como o texto original sugere:

```text
$ cat releases/v1/release.json
{
    "id": "v1",
    "commit": "cb994cc",
    "config_sha256": "bfa9c70113551d7f41cc3c455b62a2cf34f2a1a3b661ff9e61bec394609a1190",
    "manifest": "00fdc6f40434ce3f13578ef3b3ad5e5437374eca8a6f04f9aeb91da39b04cbc7",
    "created_at": "2026-12-09T20:10:59+00:00"
}
```

O `manifest` é uma impressão digital de tudo que está dentro da release. Depois o teste mudou **só a configuração**, deixando a saudação mais longa, e criou uma segunda release a partir do mesmo build:

```text
$ bin/ship release cb994cc /tmp/prod-sale.env
created v2 = build cb994cc + prod-sale.env

$ diff -r releases/v1/build releases/v2/build && echo 'build folders identical'
build folders identical

$ diff releases/v1/config.env releases/v2/config.env
2c2
< GREETING=hello from prod
---
> GREETING=hello from prod, december sale
```

Essa é a ideia central da etapa de release. **Mudar a configuração é criar uma release nova, não editar.** O código é o mesmo, byte a byte, e a diferença entre `v1` e `v2` é uma linha, registrada e com ID.

### E se alguém mexer numa release na mão?

Assim como o build, a release é somente leitura. Mas quem tem acesso suficiente sempre pode mudar permissões. Por isso a ferramenta tem o `ship verify`, que compara cada release com o seu manifesto. O teste destravou a `v1`, acrescentou uma linha num arquivo PHP e rodou a checagem:

```text
$ bin/ship verify
v1 CHANGED  manifest 102e9f080a0f
v2 OK       manifest 36f8b99dbdb9
[exit 2]
```

Sem a edição manual, o mesmo comando mostra `OK` nas duas. O somente leitura é uma proteção, e o manifesto é a prova. Juntos, respondem à pergunta "o que está rodando é mesmo o que a gente lançou?".

## Etapa 3: run

A etapa de run é a mais curta, de propósito. A ferramenta mantém um link chamado `current` que aponta para a release ativa. Um link desse tipo (um *symlink*) é só um nome que aponta para outra pasta, como um atalho. Mudar o destino é um passo único e atômico: não existe um instante sem release atual.

```php
<?php
// ship activate: cria um link novo ao lado do antigo e troca os dois num passo só.
symlink("releases/$id", "$root/.current-new");
rename("$root/.current-new", "$root/current");
```

E o `ship run` só lê a configuração da release atual e inicia o servidor. Não instala nada, não faz build e não fala com o Git:

```php
<?php
// ship run: carrega a configuração da release e inicia o app. Mais nada.
foreach (file("$cur/config.env", FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
    [$key, $value] = explode('=', $line, 2);
    putenv("$key=$value");
}
pcntl_exec(PHP_BINARY, ['-S', "127.0.0.1:$port", '-t', "$cur/build/public"]);
```

O teste ativou a `v1`, iniciou o app e perguntou quem ele era:

```text
$ bin/ship activate v1
current -> v1 (0.1 ms)
$ curl -s localhost:18080/
{"app":"shop","greeting":"hello from prod","release":"v1","commit":"cb994cc",...}
```

Depois ativou a `v2` e iniciou de novo. A resposta mudou, e o commit não:

```text
$ bin/ship activate v2
$ curl -s localhost:18080/
{"app":"shop","greeting":"hello from prod, december sale","release":"v2","commit":"cb994cc",...}
```

O app diz qual release está atendendo. Em produção, esse detalhe pequeno evita muito palpite: quando um usuário reporta um problema, você sabe exatamente em qual release ele caiu.

## O caminho de volta: rollback

Agora o teste que importa. O teste fez build e release do segundo commit (`v3`, a funcionalidade `/discount`) e funcionou:

```text
$ curl -s 'localhost:18080/discount?amount=200&percent=25'
{"amount":200,"discounted":150}
```

Depois fez o deploy do terceiro commit, o do bug, como `v4`. A checagem de saúde de sempre, `/health`, disse que estava tudo bem. A rota de verdade não:

```text
$ curl -s -o /dev/null -w 'GET /health -> %{http_code}\n' localhost:18080/health
GET /health -> 200
$ curl -s -o /dev/null -w 'GET /price?amount=100 -> %{http_code}\n' 'localhost:18080/price?amount=100'
GET /price?amount=100 -> 500
```

Uma lição lateral: uma checagem de saúde que só diz "o processo está de pé" não pega uma rota quebrada. Uma boa checagem exercita algo que o app realmente faz.

Agora o caminho de volta. O log do laboratório tinha até ali quatro linhas de `build` (uma delas foi o build repetido do primeiro commit). O teste rodou o rollback:

```text
$ bin/ship rollback
rolled back v4 -> v3 (0.2 ms)
```

Depois de reiniciar o processo, o app estava de volta ao último código bom, com a mesma configuração, e a rota quebrada voltou a funcionar:

```text
$ curl -s 'localhost:18080/price?amount=100'
{"amount":100,"with_tax":110}
```

O número de linhas de `build` no log continuou quatro. **O rollback não construiu nada.** Não rodou o Composer, não falou com o Git e não precisou de rede. Só moveu o ponteiro `current` para uma release que já existia, já tinha sido testada e já tinha sido conferida pelo `verify`. E a `v4` não foi apagada: continua na lista, para alguém olhar o que deu errado.

```text
$ bin/ship list
v1    commit=cb994cc config=bfa9c701
v2    commit=cb994cc config=97d26be6
v3 *  commit=4e7f292 config=97d26be6
v4    commit=743cad6 config=97d26be6
```

O `*` marca a release atual.

![Diagrama: quatro caixas em fila, as releases v1, v2, v3 e v4. Antes do rollback, um ponteiro current está na v4, marcada como código com bug. Depois do rollback, o ponteiro está na v3, marcada como última boa. Uma nota diz que o rollback não faz build, só aponta o current para uma release mais antiga](/images/posts/twelve-factor-build-release-run/rollback-pt.svg)

## A etapa de run não deve precisar da internet

O fator diz que a etapa de run deve ter poucas peças, porque ela pode acontecer de madrugada depois de um reboot. O teste verificou isso. Apontou o registro de pacotes para um proxy em que ninguém escuta, como se o registro estivesse fora do ar, e iniciou o app a partir da release:

```text
$ bin/ship activate v3
$ curl -s localhost:18080/health
{"status":"ok"}
start from release: 137 ms
```

O app iniciou em 137 ms com o registro fora do ar, porque tudo o que ele precisa já estava dentro da release.

Para comparar, o teste também rodou o jeito misturado: um `git clone` na pasta no ar, com `composer install` no servidor. Com o cache aquecido, a instalação levou 447 ms. Depois o teste removeu o `vendor/` e simulou um restart numa máquina limpa com o registro fora do ar:

```text
$ composer install --no-dev ...
composer exit code: 100
 - curl error 7 while downloading https://repo.packagist.org/packages.json: Failed to connect to 127.0.0.1 port 9 ...
$ ls legacy/vendor
ls: cannot access 'legacy/vendor': No such file or directory
```

No jeito misturado, o app não volta, e a falha acontece justamente quando ninguém está olhando.

## A edição manual na pasta no ar

O último teste do jeito misturado é a correção rápida. Alguém editou o `src/Pricing.php` direto na pasta no ar. No deploy seguinte, o `git pull` se recusou a rodar:

```text
$ cd legacy && git status --short
 M src/Pricing.php
$ cd legacy && git pull --ff-only
error: Your local changes to the following files would be overwritten by merge:
	src/Pricing.php
Please commit your changes or stash them before you merge.
Aborting
```

Dessa vez o Git protegeu a correção. Mas se alguém tivesse rodado `git checkout .` para passar do erro, a correção sumiria sem deixar rastro. Nos dois casos, o que roda em produção não estava em nenhum commit. Com releases, uma correção é um commit novo, um build novo e uma release nova, e passa pela mesma linha que todo o resto.

## Onde isso vive nas ferramentas de verdade

O laboratório é pequeno, mas a ideia é antiga e muito usada:

- O [Capistrano](https://capistranorb.com/) (uma ferramenta de deploy que executa comandos em servidores) é o exemplo do texto original. Ele guarda cada release numa pasta `releases`, faz do `current` um link para uma delas e tem um comando `rollback`. O laboratório copiou esse formato.
- Uma imagem do [Docker](https://www.docker.com/) é um build: o código e as dependências, congelados. A imagem mais as variáveis de ambiente passadas quando o container inicia é uma release. Iniciar o container é o run. O [Kubernetes](https://kubernetes.io/) (um sistema que roda containers em várias máquinas) guarda um histórico de revisões e consegue voltar um deployment para uma anterior.
- O [Heroku](https://www.heroku.com/), a plataforma por trás do texto original, faz o build quando você envia o código, combina o resultado com as variáveis de configuração numa release numerada e deixa você voltar para uma mais antiga.
- No [Hyperf](https://hyperf.wiki/) (um framework PHP para serviços de longa duração), o formato é o mesmo: `composer install --no-dev --classmap-authoritative` no build, e `php bin/hyperf.php start` no run. Um detalhe importa: o processo do Hyperf carrega o código na memória uma vez só. Apontar o `current` para outra release não basta, é preciso reiniciar o processo para ele enxergar. O laboratório tinha o mesmo comportamento, e todo teste reiniciou o app depois de trocar a release.

## Cuidados

- **O rollback não desfaz o banco de dados.** Se a release `v4` rodou uma migração que mudou uma tabela, voltar para a `v3` traz o código antigo, não a tabela antiga. Por isso as migrações devem ser escritas de modo que o código antigo e o novo funcionem juntos por um tempo. O laboratório não tinha banco, então isso não foi testado.
- **O laboratório é uma máquina só.** Deploys reais têm vários servidores, e a troca precisa de um plano (um por um, ou atrás de um balanceador). O laboratório não testou isso.
- **Arquivos enviados pelos usuários não pertencem à release.** A release é trocada a cada deploy, então tudo que o app grava enquanto roda precisa morar num serviço de apoio (fator IV), como um armazenamento de objetos.
- **Guarde um número limitado de releases.** Releases antigas ocupam disco. Guardar as últimas costuma bastar, e o livro-razão ainda pode listar o resto.

## Como saber se o seu projeto segue o fator V

Algumas perguntas rápidas:

- Existe uma etapa que constrói o app, separada da etapa que roda, e ela acontece em outro lugar que não o servidor de produção?
- A etapa de run precisa baixar alguma coisa, ou consegue iniciar sem rede?
- Todo deploy tem um ID que diz qual código e qual configuração ele usou?
- Quando a configuração muda, você cria uma release nova em vez de editar um arquivo no servidor?
- Dá para voltar para a versão anterior sem fazer build de novo? Quanto tempo levaria às 3 da manhã?
- É impossível, ou pelo menos detectável, alguém mudar o código na pasta no ar?

Se algumas respostas forem "não", é normal. Um bom primeiro passo é pequeno: parar de rodar `composer install` no servidor, e guardar os últimos dois ou três deploys em pastas separadas, com um link `current`.

## Próximo artigo

O próximo artigo da série trata do fator VI, **processos**: por que o app deve rodar como um ou mais processos sem estado, e onde os dados devem morar no lugar disso.

## Glossário

- **Build:** a etapa que transforma o código em algo pronto para rodar, com as dependências instaladas e os arquivos preparados.
- **Release:** um build mais a configuração de um deploy, com um ID único. Nunca muda depois de criada.
- **Run:** iniciar os processos do app a partir de uma release.
- **Rollback:** voltar para uma release anterior.
- **Imutável:** não pode ser alterado depois de criado. Uma mudança vira uma coisa nova.
- **Livro-razão (ledger):** uma lista onde você só acrescenta entradas novas e nunca edita as antigas.
- **Symlink:** um nome que aponta para outra pasta ou arquivo, como um atalho. Mudar o destino é uma operação muito rápida.
- **Atômico:** acontece de uma vez ou não acontece, sem estado pela metade no meio.
- **Hash:** uma impressão digital curta do conteúdo de um arquivo. Se um caractere muda, o hash muda.
- **Manifesto:** a lista de impressões digitais de tudo o que está dentro de uma release. Serve para conferir que nada mudou.
- **Checagem de saúde (health check):** uma requisição que diz se o app está funcionando. Só serve se exercitar algo real.

## Fontes

- [The Twelve-Factor App: V. Build, release, run](https://12factor.net/pt_br/build-release-run)
- [The Twelve-Factor App: II. Dependências](https://12factor.net/pt_br/dependencies)
- [Composer: comando install](https://getcomposer.org/doc/03-cli.md#install-i)
- [Composer: o arquivo lock](https://getcomposer.org/doc/01-basic-usage.md#installing-with-composer-lock)
- [PHP: servidor web embutido](https://www.php.net/manual/pt_BR/features.commandline.webserver.php)
- [Capistrano: estrutura da pasta de deploy](https://capistranorb.com/documentation/getting-started/structure/)
- [Docker: o que é uma imagem](https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-an-image/)
- [Kubernetes: voltar um Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment)
- [Heroku: releases](https://devcenter.heroku.com/articles/releases)
- [Hyperf: documentação](https://hyperf.wiki/)
