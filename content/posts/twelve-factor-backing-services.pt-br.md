---
title: '12 fatores: trocar o banco sem mudar o código'
date: 2026-12-07
description: 'Fator IV da série Doze fatores na prática: por que o banco, o cache e a fila são recursos anexados, trocados só com uma mudança na configuração, num app PHP.'
translationKey: twelve-factor-backing-services
series: ['Doze fatores na prática']
series_weight: 4
tags: ['Arquitetura', 'PHP']
---

Imagine um app PHP com o endereço do banco escrito num arquivo. Ele funciona bem por meses. Até que um dia o servidor do banco tem um problema de hardware, e o time precisa subir um banco novo a partir do backup da noite anterior. O banco novo fica pronto em minutos. O app, não: alguém precisa achar todos os lugares que apontam para o servidor antigo, editar o código, revisar e fazer deploy de novo, com o site fora do ar.

O banco nunca foi a parte difícil. A parte difícil era o app estar soldado a um banco específico.

Este é o quarto artigo da série **Doze fatores na prática**. No [primeiro](/pt-br/posts/twelve-factor-codebase/), o assunto foi o fator I, base de código. O [segundo](/pt-br/posts/twelve-factor-dependencies/) tratou do fator II, dependências. O [terceiro](/pt-br/posts/twelve-factor-config/) tratou do fator III, configuração, e colocou endereços e senhas em variáveis de ambiente. Agora é a vez do fator IV, **serviços de apoio**: por que o banco, o cache e a fila são recursos que o app conecta como numa tomada, e como trocar um deles mudando só a configuração, em PHP puro.

## Antes de começar: três palavras

- **Serviço de apoio:** um serviço que o app usa pela rede no funcionamento normal. Um banco de dados, um cache, uma fila, um servidor de e-mail, um armazenamento de objetos.
- **Identificador do recurso:** o endereço que o app usa para chegar a esse serviço, em geral uma URL com as credenciais dentro, como `DATABASE_URL`. Ele fica na configuração, não no código.
- **Anexar e desanexar:** apontar o app para um serviço, ou deixar de apontar, mudando só esse identificador.

## O que o fator IV diz

O texto original diz que o app deve tratar os serviços de apoio como **recursos anexados**. Cada um é acessado por uma URL ou outro localizador guardado na configuração, e o código **não faz distinção** entre um serviço que o time mantém e um serviço de terceiros.

Na prática, um deploy deve conseguir trocar um MySQL local por um MySQL gerenciado de um provedor de nuvem, ou um servidor de e-mail local por um serviço de e-mail na internet, **sem nenhuma mudança no código**. Só o identificador na configuração muda.

O texto original também conta uma pequena história. O banco começa a dar problema por causa de uma falha de hardware. Alguém sobe um banco novo, restaurado de um backup recente. O banco antigo é desanexado, o novo é anexado, e, de novo, o código não muda. É exatamente a história do começo deste artigo, só que com final feliz.

Uma analogia ajuda. Pense num abajur e nas tomadas de uma casa. O abajur é o app. A tomada é o banco. Quando você leva o abajur para outro quarto, não abre o abajur para soldar um fio novo na parede. Tira da tomada e liga em outra. O abajur não sabe, e nem precisa saber, em qual tomada está.

![Diagrama: um deploy do app no centro, com setas para quatro serviços de apoio: um banco Postgres, um cache Redis, um serviço de e-mail e um armazenamento de objetos. Cada seta tem uma URL, e cada URL é um identificador de recurso que fica na configuração](/images/posts/twelve-factor-backing-services/attached-pt.svg)

## O que é serviço de apoio, e o que não é

A pergunta que separa uma coisa da outra é simples: **o app chega nisso pela rede, e o endereço pode mudar de um deploy para outro sem mudar o código?**

| Serviço de apoio (pela rede, anexado pela configuração) | Não é serviço de apoio |
| --- | --- |
| Postgres, MySQL, Redis, Memcached | Um pacote do Composer (isso é o fator II) |
| RabbitMQ ou outra fila | Rotas, regras de formulário, nomes de tabela (configuração interna, fator III) |
| Um servidor ou uma API de e-mail | Um arquivo que o processo grava no próprio disco |
| Armazenamento de objetos, uma API de pagamento | O próprio runtime do PHP |

A coluna da esquerda tem uma coisa em comum: o app conversa com ela por um endereço. A coluna da direita é parte do build, parte do código ou algo local do processo.

## Local ou de terceiros, o código não liga

Um Postgres rodando no Docker de um notebook e um Postgres gerenciado em produção são a mesma coisa para o app: um endereço com usuário e senha.

Um erro muito comum é escrever essa diferença no código:

```php
<?php
// Jeito errado: o código sabe em qual deploy está.
if (getenv('APP_ENV') === 'production') {
    $host = 'db.prod.internal';
} else {
    $host = 'localhost';
}
```

Parece inofensivo, mas a distinção continua dentro do código. Um ambiente novo, como um servidor de homologação ou uma segunda região, significa um `if` novo e um deploy novo. O jeito certo é um único caminho de conexão, e um identificador diferente em cada deploy.

## O identificador: uma URL na configuração

O fator III usou variáveis separadas, como `DB_HOST` e `DB_PASSWORD`. Isso continua valendo para o fator IV. Outro formato comum, usado no texto original e por plataformas como o [Heroku](https://www.heroku.com/) (uma plataforma de hospedagem que roda apps sem você gerenciar servidores), é uma única URL com o identificador inteiro dentro:

```text
DATABASE_URL=postgres://app:secret-a@127.0.0.1:55432/app
```

Lendo da esquerda para a direita: o protocolo é `postgres`, o usuário é `app`, a senha é `secret-a`, o host é `127.0.0.1`, a porta é `55432` e o banco se chama `app`. A vantagem é que o identificador inteiro anda junto. Quando a senha muda ou o banco muda de lugar, uma variável muda.

Em PHP, a função `parse_url()` já separa uma URL em partes. O laboratório deste artigo tem uma função pequena para isso, mais a `env_required()` do fator III, que para o app na inicialização quando falta uma variável:

```php
<?php
function parse_resource_url(string $url): array
{
    $parts = parse_url($url);
    if ($parts === false || !isset($parts['scheme'])) {
        fwrite(STDERR, "Config error: invalid resource URL\n");
        exit(1);
    }

    return [
        'scheme' => $parts['scheme'],
        'host'   => $parts['host'] ?? '',
        'port'   => isset($parts['port']) ? (int) $parts['port'] : null,
        'user'   => isset($parts['user']) ? urldecode($parts['user']) : null,
        'pass'   => isset($parts['pass']) ? urldecode($parts['pass']) : null,
        'path'   => ltrim($parts['path'] ?? '', '/'),
    ];
}

function load_config(): array
{
    return [
        'database' => parse_resource_url(env_required('DATABASE_URL')),
        'cache'    => parse_resource_url(env_required('CACHE_URL')),
    ];
}
```

Com as partes na mão, a conexão com o [PDO](https://www.php.net/manual/pt_BR/book.pdo.php) (a camada de banco de dados do PHP) só monta o DSN, a string que o driver usa para abrir a conexão:

```php
<?php
$db  = $config['database'];
$dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s', $db['host'], $db['port'] ?? 5432, $db['path']);
$pdo = new PDO($dsn, $db['user'], $db['pass'] ?? '');
```

Um detalhe: se a senha tiver caracteres como `@` ou `:`, eles precisam ser codificados na URL (`@` vira `%40`), e é por isso que a função usa `urldecode()`.

Quem usa [Hyperf](https://hyperf.wiki/) (um framework PHP para serviços de longa duração e alto desempenho) já segue essa ideia. O arquivo de configuração do banco lê tudo do ambiente, em variáveis separadas:

```php
<?php
// config/autoload/databases.php
return [
    'default' => [
        'driver'   => env('DB_DRIVER', 'pgsql'),
        'host'     => env('DB_HOST', '127.0.0.1'),
        'port'     => env('DB_PORT', 5432),
        'database' => env('DB_DATABASE', 'app'),
        'username' => env('DB_USERNAME', 'app'),
        'password' => env('DB_PASSWORD'),
    ],
];
```

Esse trecho é só uma ilustração; o laboratório não rodou o Hyperf. URL ou variáveis separadas, o ponto é o mesmo: o identificador é configuração, não código.

## O laboratório: anexar o primeiro banco

O laboratório deste artigo subiu dois bancos Postgres e dois caches Redis com o [Docker Compose](https://docs.docker.com/compose/) (uma ferramenta que sobe vários containers a partir de um arquivo). Vamos chamá-los de banco A, banco B, cache A e cache B. Cada um tem seu próprio endereço e sua própria senha. Depois rodou um app PHP pequeno, sem framework, que lê só duas variáveis: `DATABASE_URL` e `CACHE_URL`.

Primeiro, sem nada definido, o app se recusou a subir, igual ao fator III:

```text
$ php src/app.php status
Config error: required environment variable DATABASE_URL is not set
[exit 1]
```

Depois o teste anexou o banco A e o cache A, gravou uma nota e salvou um valor no cache:

```text
$ export DATABASE_URL=postgres://app:secret-a@127.0.0.1:55432/app
$ export CACHE_URL=redis://127.0.0.1:56379

$ php src/app.php status
database: postgres 127.0.0.1:55432/app
cache: redis 127.0.0.1:56379
password length=8

$ php src/app.php write "hello from A"
saved note id=1 on postgres 127.0.0.1:55432/app

$ php src/app.php cache-set greeting hello
cache set greeting=hello via redis 127.0.0.1:56379
```

Repare que o `status` mostra o host e a porta, mas só o **tamanho** da senha. O mesmo hábito do fator III: endereço pode aparecer no log, segredo não.

## Trocar só o cache

Em seguida, o teste mudou só o `CACHE_URL`, apontando para o cache B:

```text
$ CACHE_URL=redis://127.0.0.1:56380 php src/app.php cache-get greeting
cache get greeting=MISS via redis 127.0.0.1:56380

$ CACHE_URL=redis://127.0.0.1:56380 php src/app.php list
notes on postgres 127.0.0.1:55432/app:
1	hello from A
```

O cache novo está vazio, então o valor não estava lá (um *miss*). A nota, porém, continua no banco A, porque o identificador do banco não mudou. Voltando para o cache A, o valor `hello` continuava lá.

A lição: **cada serviço de apoio é um recurso separado**. Trocar o cache não muda o banco de lugar, e vice-versa. O teste também comparou um hash (uma impressão digital do conteúdo do arquivo) de todos os arquivos PHP antes e depois, e nenhum mudou.

## Trocar o banco: restaurar e anexar

Agora a história do texto original, rodando de verdade. Primeiro, o teste apontou o `DATABASE_URL` para o banco B, que estava vazio. O app funcionou, mas não listou nenhuma nota. O banco A ficou intacto, ainda com `hello from A`.

Depois fez um backup do banco A com o `pg_dump` (a ferramenta do Postgres que exporta um banco para um arquivo) e restaurou no banco B com o `psql` (o cliente de linha de comando do Postgres):

```text
$ docker compose exec -T db-a pg_dump -U app -d app --no-owner --no-acl --clean --if-exists > outputs/db-a.dump.sql
$ docker compose exec -T db-b psql -U app -d app -v ON_ERROR_STOP=1 -q < outputs/db-a.dump.sql
```

Com o backup no lugar, o mesmo app, com o mesmo código, foi anexado ao banco B:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/app.php list
notes on postgres 127.0.0.1:55433/app:
1	hello from A
```

A nota gravada no A agora é lida do B. Entre as duas execuções, a única coisa que mudou foi uma variável de ambiente.

![Diagrama: o mesmo build dos dois lados. À esquerda, DATABASE_URL aponta para o banco A, que guarda a nota hello from A. À direita, só a URL mudou, e aponta para o banco B, restaurado de um backup do A, com a mesma nota. O código não mudou](/images/posts/twelve-factor-backing-services/swap-pt.svg)

## O que quebra quando o endereço está no código

O laboratório também tem um script escrito do jeito errado, com o endereço e a senha dentro do arquivo:

```php
<?php
// Jeito errado: o endereço e a senha do banco estão escritos no código.
$pdo = new PDO('pgsql:host=127.0.0.1;port=55432;dbname=app', 'app', 'secret-a');
```

Com o `DATABASE_URL` apontando para o banco B, esse script ignorou a variável e continuou gravando no banco A:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/01-hardcoded.php write "written by hardcoded script"
hardcoded saved note id=2 on 127.0.0.1:55432
```

É um bug silencioso: o time acha que o app foi para o banco novo, mas uma parte dele continua gravando no antigo.

Então o teste parou o banco A, simulando o servidor quebrado do começo do artigo. O script com o endereço no código falhou na hora:

```text
$ php src/01-hardcoded.php list
PHP Fatal error:  Uncaught PDOException: SQLSTATE[08006] [7] connection to server at "127.0.0.1", port 55432 failed: Connection refused
[exit 255]
```

O app que lê a URL, já apontado para o banco B, continuou funcionando:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/app.php list
notes on postgres 127.0.0.1:55433/app:
1	hello from A
```

Para consertar o primeiro script, alguém precisa editar o código e fazer deploy de novo. Para consertar o segundo, não havia nada para consertar.

## Onde o identificador fica nas plataformas de verdade

Nas plataformas de hospedagem, as coisas já funcionam assim. O Heroku, por exemplo, [coloca o endereço do banco no `DATABASE_URL`](https://devcenter.heroku.com/articles/provisioning-heroku-postgres) quando um banco é anexado, e consegue promover outro banco a principal mudando essa variável e reiniciando o app. A documentação do Heroku também avisa que essa URL pode mudar a qualquer momento, quando uma senha é trocada ou um servidor é recuperado. Por isso o app lê o identificador na inicialização e nunca copia esse valor para o código.

No Docker e no Kubernetes, a ideia é a mesma do fator III: uma imagem só, e os identificadores entram como variáveis de ambiente quando o container sobe.

## Cuidado ao trocar o tipo de banco

O fator IV promete trocas **com o mesmo protocolo**: um Postgres por outro Postgres, um Redis por outro Redis, um servidor de e-mail por um serviço de e-mail que fala o mesmo protocolo. Os exemplos do texto original ficam nessa linha.

Trocar Postgres por MySQL é outra história. O driver muda, o DSN muda e parte do SQL pode mudar também. A URL continua na configuração, mas existe trabalho de verdade no código. O fator IV tira o atrito de mudar **onde** o serviço está, não de mudar **o que** o serviço é.

## Como saber se o seu projeto segue o fator IV

Algumas perguntas rápidas:

- O app chega no banco, no cache, na fila e no serviço de e-mail pela configuração, nunca por endereços escritos no código?
- O mesmo build consegue apontar para outro banco mudando só o `DATABASE_URL` (ou as variáveis equivalentes)?
- Existe algum `if` no código que escolhe o host de acordo com o ambiente?
- Se o banco tivesse que ser substituído hoje, daria para anexar um novo, restaurado de backup, sem deploy?
- O cache e o banco são independentes, de forma que dá para trocar um sem mexer no outro?
- O app consegue registrar no log onde está conectado (host e porta) sem vazar a senha?

Se alguma resposta for "não", esse é um bom lugar para começar. E aqui o lado de responsabilidade do fator III fica ainda mais forte. Quando cada serviço de apoio é um identificador na configuração, mudar um banco de lugar, trocar uma senha ou se recuperar de um servidor quebrado vira uma operação de rotina do time, e não uma caça no código sob pressão.

## Próximo artigo

O próximo artigo da série trata do fator V, **build, release, run**: por que transformar o código num app rodando deve acontecer em três etapas separadas, e o que dá errado quando elas se misturam.

## Glossário

- **Serviço de apoio:** um serviço que o app usa pela rede no funcionamento normal, como banco, cache, fila, e-mail ou armazenamento de objetos.
- **Recurso:** um serviço de apoio específico anexado a um deploy. Dois bancos contam como dois recursos.
- **Identificador do recurso:** o endereço e as credenciais que o app usa para chegar ao recurso, muitas vezes uma URL como `DATABASE_URL`.
- **Anexar e desanexar:** apontar o app para um recurso, ou deixar de apontar, mudando só o identificador na configuração.
- **DSN:** a string que o driver do banco usa para abrir a conexão, como `pgsql:host=...;port=...;dbname=...`.
- **Backup e restauração:** exportar um banco para um arquivo, e carregar esse arquivo em outro banco.
- **Cache miss:** quando o valor não está no cache, e o app precisa buscar ou calcular de novo.
- **Hash:** uma impressão digital curta do conteúdo de um arquivo. Se um caractere muda, o hash muda.

## Fontes

- [The Twelve-Factor App: IV. Serviços de Apoio](https://12factor.net/pt_br/backing-services)
- [The Twelve-Factor App: III. Configurações](https://12factor.net/pt_br/config)
- [PHP: parse_url](https://www.php.net/manual/pt_BR/function.parse-url.php)
- [PHP: DSN do PDO_PGSQL](https://www.php.net/manual/pt_BR/ref.pdo-pgsql.connection.php)
- [Heroku: provisionar o Heroku Postgres](https://devcenter.heroku.com/articles/provisioning-heroku-postgres)
- [Hyperf: início rápido do banco de dados](https://hyperf.wiki/3.1/#/en/db/quick-start)
- [Docker Compose: definir variáveis de ambiente](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/)
- [PostgreSQL: pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html)
