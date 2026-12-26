---
title: '12 fatores: o app escuta na própria porta'
date: 2027-01-11
description: 'Fator VII da série Doze fatores na prática: por que um app deve escutar pedidos por conta própria, numa porta, em vez de depender de um servidor web configurado fora dele, mostrado com um servidor HTTP Swoole em PHP puro.'
translationKey: twelve-factor-port-binding
series: ['Doze fatores na prática']
series_weight: 7
tags: ['Arquitetura', 'PHP']
---

Um time quer rodar uma segunda cópia de um app no mesmo servidor, para testar uma versão nova ao lado da antiga. O código é o mesmo, então deveria ser simples: iniciar de novo. Mas a segunda cópia se recusa a iniciar. A porta já está em uso. E a porta não está escrita em lugar nenhum do app. Ela está escrita num arquivo de configuração que mora fora do código, junto com a pasta onde o app está instalado. Para rodar a segunda cópia, alguém precisa copiar esse arquivo e mudar a porta, a pasta e alguns outros caminhos.

É um problema pequeno, mas mostra um maior: o app não controla totalmente como ele é alcançado. Parte do que faz dele "um serviço na rede" mora fora dele.

Este é o sétimo artigo da série **Doze fatores na prática**. O [primeiro](/pt-br/posts/twelve-factor-codebase/) tratou do fator I, base de código. O [segundo](/pt-br/posts/twelve-factor-dependencies/) tratou do fator II, dependências. O [terceiro](/pt-br/posts/twelve-factor-config/) tratou do fator III, configuração. O [quarto](/pt-br/posts/twelve-factor-backing-services/) tratou do fator IV, serviços de apoio. O [quinto](/pt-br/posts/twelve-factor-build-release-run/) tratou do fator V, build, release, run. O [sexto](/pt-br/posts/twelve-factor-processes/) tratou do fator VI, processos, e mostrou por que o app não deve guardar nada dentro dos seus processos. Agora é a vez do fator VII, **vínculo de porta (port binding)**: por que o app deve escutar pedidos por conta própria, numa porta, em vez de depender de um servidor web configurado fora dele.

## Antes de começar: seis palavras

- **Porta:** uma porta numerada numa máquina. Um programa que quer receber pedidos pela rede escolhe uma porta e fica esperando ali. Por exemplo, o tráfego web costuma chegar na porta 80 ou 443.
- **Escutar numa porta (bind):** tomar uma porta para si. Quando um programa faz bind na porta 8080, ele passa a ser quem recebe o que chega nessa porta.
- **Servidor web:** um programa que recebe pedidos HTTP e decide o que fazer com eles, como o [nginx](https://nginx.org/) (um servidor web muito usado).
- **Swoole:** uma extensão para [PHP](https://www.php.net/) que permite ao PHP rodar como um servidor de longa duração. Com o [Swoole](https://www.swoole.com/), o próprio processo PHP escuta numa porta e responde pedidos HTTP, sem outro servidor web na frente.
- **Worker:** um processo que faz o trabalho. Um servidor Swoole tem um processo master, que escuta na porta, e vários processos worker, que executam o código do app.
- **Autossuficiente:** leva consigo tudo o que precisa para fazer o seu trabalho. Aqui, um app que consegue receber pedidos HTTP sem que outro programa seja configurado para ele.

## O que o fator VII diz

O texto original começa descrevendo como apps web eram muitas vezes publicados: dentro de um container de servidor web. Um app Java podia rodar dentro do [Apache Tomcat](https://tomcat.apache.org/), por exemplo. Por muito tempo, a configuração comum em PHP seguiu a mesma ideia: um servidor web como o nginx recebia o pedido HTTP e o passava ao php-fpm, um conjunto de processos PHP que executam o código para o servidor web.

O fator diz que um app doze fatores é **completamente autossuficiente**. Ele não depende de um servidor web injetado no ambiente de execução para criar um serviço web. Em vez disso, **o app web exporta HTTP como um serviço escutando numa porta**, e atende os pedidos que chegam nessa porta.

O texto original acrescenta duas observações:

- No desenvolvimento local, quem desenvolve acessa o app numa URL como `http://localhost:5000/`. Em produção, uma camada de roteamento envia os pedidos de um endereço público para os processos que escutam nas portas.
- Isso normalmente é feito declarando a biblioteca do servidor como uma dependência ([fator II](/pt-br/posts/twelve-factor-dependencies/)). O código do servidor faz parte do app, não do ambiente.

E uma consequência: **escutar numa porta também significa que um app pode se tornar um serviço de apoio para outro app**, fornecendo a sua URL como identificador do recurso na configuração do app que o usa. Isso se conecta ao [fator IV](/pt-br/posts/twelve-factor-backing-services/).

Uma analogia ajuda. Pense numa loja. No modelo injetado, a loja é uma sala dentro de um shopping. O shopping decide qual porta a loja usa, para onde as placas apontam e o que acontece se a loja mudar de andar. No modelo de vínculo de porta, a loja tem a sua própria porta para a rua, com o seu próprio número. Ela pode mudar de rua e continuar funcionando, porque a porta vai junto com ela.

## O modelo antigo: um servidor web na frente do php-fpm

Por muitos anos, o jeito usual de colocar um app PHP no ar foi nginx (ou Apache) mais php-fpm. O php-fpm, o PHP FastCGI Process Manager, é um conjunto de processos PHP que esperam trabalho de um servidor web. Funciona bem, e ainda roda uma quantidade enorme de sites. Mas nessa configuração, o app não escuta HTTP. O servidor web escuta.

A configuração do nginx decide qual porta recebe os pedidos, qual pasta contém o app e qual arquivo PHP roda. O código do app não sabe nada disso. Se a porta muda, ou a pasta muda de lugar, a mudança acontece fora do app.

![Diagrama: um cliente manda um pedido HTTP ao nginx, que é dono da porta e da pasta. O nginx passa o pedido por FastCGI ao php-fpm, que executa o código PHP. O código do app não conhece a porta. Abaixo, uma caixa com a configuração do nginx e o pool do php-fpm, com portas, pasta e script, aponta para o nginx e o php-fpm](/images/posts/twelve-factor-port-binding/injected-pt.svg)

Isso não é uma crítica ao nginx ou ao php-fpm. O ponto do fator é sobre **onde o conhecimento mora**: dentro do app, ou no ambiente em volta dele.

Hoje, muitos serviços PHP usam outro modelo. Com o Swoole, o processo PHP continua vivo e escuta numa porta por conta própria. O [Hyperf](https://hyperf.wiki/), um framework PHP construído sobre o Swoole, inicia o seu servidor HTTP desse jeito. Outros servidores de aplicação, como o [FrankenPHP](https://frankenphp.dev/) e o [RoadRunner](https://roadrunner.dev/), também deixam o app escutar na própria porta. O laboratório deste artigo usa o Swoole.

## O laboratório: o mesmo app, dois modelos

O laboratório tem um app pequeno em PHP puro. Sem framework. Ele tem três rotas:

- `/` diz quem respondeu: o runtime, o ID do processo e a porta;
- `/price` devolve um preço com imposto;
- `/checkout` pede o preço a outro app, o serviço de preços, e soma o frete.

As mesmas rotas rodaram em dois modelos:

1. **O modelo antigo:** o nginx 1.26 recebeu HTTP, e o php-fpm 8.4 executou o código. É só o contraste do "antes".
2. **O modelo Swoole:** um servidor HTTP Swoole 6.3 (`Swoole\Http\Server`) em PHP puro, que lê a variável de ambiente `PORT` e escuta nessa porta. O Swoole rodou a partir da imagem Docker oficial [phpswoole/swoole](https://hub.docker.com/r/phpswoole/swoole).

Tudo rodou numa única máquina, no endereço de loopback.

## O modelo antigo no laboratório

O primeiro teste iniciou o nginx e o php-fpm:

```text
GET http://127.0.0.1:18780/                    {"app":"shop","runtime":"php-fpm behind nginx","pid":140403,"port":18780}  [HTTP 200]
```

Funciona. Mas a porta está na configuração do nginx, junto com a pasta e o script:

```text
listen 127.0.0.1:18780;
root /workspace/labs/twelve-factor-port-binding/app;
fastcgi_param SCRIPT_FILENAME $document_root/index.php;
fastcgi_pass 127.0.0.1:18790;
```

Depois o teste tentou iniciar uma segunda cópia com a mesma configuração, como o time da abertura do artigo:

```text
-- start a second copy with the same config (same HTTP port 18780):
nginx: [emerg] bind() to 127.0.0.1:18780 failed (98: Address already in use)
-- a second copy needs a second nginx config and a second php-fpm pool, with new ports:
started php-fpm pool b on 127.0.0.1:18791 (pid 140433)
started nginx b on 127.0.0.1:18781 -> php-fpm 127.0.0.1:18791
```

A segunda cópia precisou de dois arquivos de configuração novos fora do app. E quando a pasta do app mudou de lugar, o nginx continuou apontando para a pasta antiga, e a resposta virou um erro:

```text
-- the app folder moves:
GET http://127.0.0.1:18780/                      [HTTP 500]
```

## Swoole: o app escuta na própria porta

A versão Swoole é curta. Ela lê a porta do ambiente, cria o servidor HTTP nessa porta e responde as rotas:

```php
<?php
use Swoole\Http\Server;

// A porta vem da variável de ambiente PORT.
$port = getenv('PORT');
if ($port === false || $port === '') {
    fwrite(STDERR, "PORT is not set\n");
    exit(1);
}

$server = new Server('127.0.0.1', (int) $port);
$server->set(['worker_num' => (int) (getenv('WORKERS') ?: 2)]);

$server->on('request', function ($request, $response) use ($port) {
    // as rotas do app
});

$server->start();
```

A porta é configuração, e vem do ambiente, como pede o [fator III](/pt-br/posts/twelve-factor-config/). O teste iniciou duas cópias do mesmo código, mudando só o `PORT`:

```text
started Swoole app a with PORT=18701 (container tf7-swoole-a)
GET http://127.0.0.1:18701/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18701/price?amount=200    {"amount":200,"with_tax":220,"served_by_pid":12}  [HTTP 200]
-- a second copy from the same code, only PORT changes:
started Swoole app b with PORT=18702 (container tf7-swoole-b)
GET http://127.0.0.1:18702/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18702}  [HTTP 200]
-- environment of each copy:
copy a: PORT=18701 APP_NAME=shop 
copy b: APP_NAME=shop PORT=18702 
```

Duas cópias, duas portas, **nenhum arquivo de configuração fora do app**. A única diferença é uma variável de ambiente.

O app também se recusa a iniciar quando a porta está faltando, é inválida ou já está em uso, em vez de adivinhar:

```text
-- PORT missing or invalid: the app refuses to start
Swoole app c did not start:
PORT is not set
exit code 1
Swoole app d did not start:
PORT is not a valid port: abc
exit code 1
-- PORT already taken by another copy:
Swoole app e did not start:
failed to listen server port[127.0.0.1:18701], Error: Address already in use[98]
exit code 1
```

E quando a pasta mudou de lugar, nada precisou ser editado:

```text
moved app/ to app-v2/, started with PORT=18703, no config edited
GET http://127.0.0.1:18703/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18703}  [HTTP 200]
```

![Diagrama: um cliente manda pedidos HTTP para duas cópias do mesmo app Swoole. A cópia a escuta em PORT 18701 e a cópia b escuta em PORT 18702. Uma caixa à direita diz mesmo código, mesmo comando de início, só o PORT muda](/images/posts/twelve-factor-port-binding/self-contained-pt.svg)

## Um proxy na frente

Escutar numa porta não significa que todo app fica exposto direto na internet. Em produção, uma camada de roteamento costuma ficar na frente, como diz o texto original. A diferença é que essa camada só repassa HTTP para uma porta. Ela não precisa saber onde está o código nem qual script rodar.

O teste colocou um proxy minúsculo, escrito em PHP puro, na frente das duas cópias Swoole. Ele manda cada pedido para a próxima cópia, em round robin:

```text
started proxy on 127.0.0.1:18700 -> 127.0.0.1:18701,127.0.0.1:18702
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18702}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18702}  [HTTP 200]
...
-- requests per copy, 20 requests through the proxy:
     10 "port":18701
     10 "port":18702
```

De 20 pedidos, 10 foram para a cópia na porta 18701 e 10 para a cópia na porta 18702. O cliente só conhece a porta 18700.

## Um app Swoole como serviço de apoio de outro

O teste seguinte usou a rota `/checkout`. O app de checkout precisa de um preço, e pede ao serviço de preços por HTTP. Os dois são apps Swoole. O endereço do serviço de preços vem de `PRICE_SERVICE_URL`:

```text
started Swoole app price with PORT=18705 (container tf7-swoole-price)
started Swoole app checkout with PORT=18706 (container tf7-swoole-checkout)
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18705","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
-- the price service moves to another port; only the URL changes
GET http://127.0.0.1:18706/checkout?amount=200 {"error":"price service unavailable","price_service":"http://127.0.0.1:18705"}  [HTTP 502]
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18707","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
```

O serviço de preços mudou da porta 18705 para a porta 18707. Enquanto o app de checkout ainda tinha a URL antiga, ele respondeu 502. Depois de mudar só o `PRICE_SERVICE_URL`, voltou a funcionar. O serviço de preços é um serviço de apoio, anexado por uma URL, exatamente como os bancos de dados do fator IV.

![Diagrama: um cliente manda um pedido ao app de checkout, um app Swoole na PORT 18706. O app de checkout chama o serviço de preços, outro app Swoole na PORT 18705, por HTTP, usando a URL em PRICE_SERVICE_URL](/images/posts/twelve-factor-port-binding/backing-service-pt.svg)

## Dentro de um app Swoole: um master, vários workers

Um servidor Swoole não é um processo só. Ele inicia um processo master, que escuta na porta, e um número de processos worker, que executam o código do app. O teste olhou os processos dentro do container:

```text
PID                 PPID                CMD
204505              204493              php /lab/swoole.php
204514              204505              php /lab/swoole.php
204515              204505              php /lab/swoole.php
-- which worker answered 10 requests:
      2 "worker_pid":12
      8 "worker_pid":13
```

Com `WORKERS=2`, há um master e dois workers, e os dois workers responderam pedidos. Com `WORKERS=4`:

```text
-- with WORKERS=4:
PID                 PPID                CMD
204701              204687              php /lab/swoole.php
204710              204701              php /lab/swoole.php
204711              204701              php /lab/swoole.php
204712              204701              php /lab/swoole.php
204713              204701              php /lab/swoole.php
      2 "worker_pid":14
     18 "worker_pid":16
```

Um master e quatro workers. Todos compartilham a mesma porta. Essa é a ligação com o próximo fator: um app escutando numa porta ainda pode rodar vários processos por dentro.

![Diagrama: um cliente manda pedidos HTTP ao processo master de um app Swoole, que escuta em PORT 18701. O master passa os pedidos aos workers 1, 2 e 3, que os respondem](/images/posts/twelve-factor-port-binding/process-model-pt.svg)

## Resumo do laboratório

| Pergunta | Modelo antigo: nginx + php-fpm | App Swoole |
| --- | --- | --- |
| Quem escuta HTTP? | nginx | o próprio app |
| Onde a porta está escrita? | na configuração do nginx, fora do app | na variável de ambiente `PORT` |
| Segunda cópia na mesma máquina | nova configuração do nginx e novo pool do php-fpm | mesmo comando, outro `PORT` |
| Arquivos de configuração fora do app, por cópia | 2 | 0 |
| A pasta do app muda de lugar | HTTP 500, correção fora do app | nada para editar, HTTP 200 |
| Atrás de um proxy | n/a | 20 pedidos divididos 10 e 10 entre duas cópias |

## Onde isso vive nas ferramentas de verdade

- O [Swoole](https://www.swoole.com/) dá ao PHP um servidor HTTP que roda dentro do processo PHP e escuta numa porta.
- O [Hyperf](https://hyperf.wiki/) é construído sobre o Swoole. Ele inicia com `php bin/hyperf.php start`, e a porta do seu servidor HTTP é definida na configuração do servidor, que pode ler o ambiente.
- O [FrankenPHP](https://frankenphp.dev/) e o [RoadRunner](https://roadrunner.dev/) são servidores de aplicação para PHP que também seguem a ideia do app escutando na própria porta.
- Containers seguem a mesma ideia. Uma imagem [Docker](https://www.docker.com/) declara a porta em que o app escuta, e a plataforma faz o mapeamento. No [Kubernetes](https://kubernetes.io/) (um sistema que roda containers em muitas máquinas), um container lista as suas portas, e um Service envia tráfego para elas.

## Cuidados

- **Autossuficiente não quer dizer exposto.** Um app em produção normalmente fica atrás de uma camada de roteamento ou de um balanceador que cuida do TLS (a criptografia do HTTPS), dos endereços públicos e do roteamento. O fator é sobre o app conseguir escutar por conta própria, não sobre remover tudo o que fica na frente dele.
- **Um servidor de longa duração mantém a memória entre pedidos.** Isso é útil para a velocidade, mas significa que um estado pode ficar na memória sem querer, como explicou o [fator VI](/pt-br/posts/twelve-factor-processes/).
- **nginx na frente do php-fpm não está errado por si só.** Muitos sistemas em produção usam isso bem. O custo aparece quando a configuração do servidor web vira parte de como o app é publicado, copiado e movido.
- **O laboratório é pequeno.** Ele rodou numa máquina, com um app e um proxy simples. Não testou TLS, roteamento público nem várias máquinas.

## Como saber se o seu projeto segue o fator VII

Algumas perguntas rápidas:

- O app consegue iniciar e responder pedidos HTTP com um único comando, sem um servidor web configurado fora dele?
- Onde a porta está escrita? No ambiente do app, ou num arquivo de configuração do servidor?
- Para rodar uma segunda cópia na mesma máquina, você só muda uma porta, ou copia e edita arquivos de configuração do servidor?
- Se a pasta do app mudar de lugar, algo fora do app precisa mudar?
- Quando um app chama outro, ele usa uma URL vinda da sua configuração?

Se algumas respostas forem "não", isso é comum em projetos PHP com muita história. Um bom primeiro passo é fazer o app rodar com um comando e uma variável `PORT`, mesmo que a produção ainda use nginx na frente.

## Próximo artigo

O próximo artigo da série trata do fator VIII, **concorrência**: como o app escala rodando mais processos, e como tipos diferentes de trabalho podem rodar em tipos diferentes de processo.

## Glossário

- **Porta:** uma porta numerada numa máquina onde um programa espera pedidos pela rede.
- **Bind:** tomar uma porta, para que o programa receba o que chega ali.
- **Vínculo de porta (port binding):** o próprio app escuta numa porta e exporta HTTP como um serviço.
- **Servidor web:** um programa que recebe pedidos HTTP, como o nginx.
- **php-fpm:** um conjunto de processos PHP que executam código para um servidor web.
- **Swoole:** uma extensão PHP que permite ao PHP rodar como um servidor de longa duração que escuta numa porta.
- **Processo master:** no Swoole, o processo que escuta na porta e gerencia os workers.
- **Worker:** um processo que executa o código do app e responde pedidos.
- **Autossuficiente:** leva consigo tudo o que precisa para fazer o seu trabalho.
- **Camada de roteamento:** um componente na frente do app que envia os pedidos públicos para a porta certa.
- **Variável de ambiente:** um valor dado a um processo quando ele inicia, como `PORT`.
- **Serviço de apoio:** um serviço que o app usa pela rede, como um banco de dados ou outro app.

## Fontes

- [The Twelve-Factor App: VII. Port binding](https://12factor.net/port-binding)
- [The Twelve-Factor App: III. Config](https://12factor.net/config)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [Swoole: documentação](https://wiki.swoole.com/)
- [Swoole: imagem Docker oficial](https://hub.docker.com/r/phpswoole/swoole)
- [Hyperf: documentação](https://hyperf.wiki/)
- [nginx](https://nginx.org/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/en/install.fpm.php)
- [FrankenPHP: documentação](https://frankenphp.dev/docs/)
- [RoadRunner: documentação](https://docs.roadrunner.dev/)
- [Apache Tomcat](https://tomcat.apache.org/)
- [Docker: rede de containers](https://docs.docker.com/engine/network/)
- [Kubernetes: Service](https://kubernetes.io/docs/concepts/services-networking/service/)
